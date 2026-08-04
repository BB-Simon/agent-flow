import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentUsage } from '../agents/agents.types';
import { WorkflowsService } from '../workflows/workflows.service';
import { ListRunsQueryDto } from './dto/list-runs-query.dto';
import { ResumeRunDto } from './dto/resume-run.dto';
import { StartRunDto } from './dto/start-run.dto';
import {
  Activation,
  ExecutionJobData,
  PausedState,
  WorkflowGraph,
} from './execution.types';

const EMPTY_USAGE: AgentUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
};

@Injectable()
export class ExecutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflowsService: WorkflowsService,
    @InjectQueue('execution')
    private readonly executionQueue: Queue<ExecutionJobData>,
  ) {}

  async startRun(teamId: string, workflowId: string, dto: StartRunDto) {
    const workflow = await this.workflowsService.findOne(teamId, workflowId);
    const graph = workflow.graphJson as unknown as WorkflowGraph;

    if (!graph.nodes?.some((n) => n.type === 'InputNode')) {
      throw new BadRequestException(
        'Workflow has no InputNode to start execution from',
      );
    }

    const run = await this.prisma.run.create({
      data: { workflowId, status: 'queued', input: dto.input ?? '' },
    });

    await this.executionQueue.add('run', { runId: run.id });

    return run;
  }

  async listRuns(teamId: string, workflowId: string, query: ListRunsQueryDto) {
    await this.workflowsService.findOne(teamId, workflowId); // 404s if not this team's workflow

    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;

    const [runs, total] = await Promise.all([
      this.prisma.run.findMany({
        where: { workflowId },
        orderBy: { startedAt: 'desc' },
        skip: offset,
        take: limit,
        select: {
          id: true,
          status: true,
          input: true,
          startedAt: true,
          finishedAt: true,
        },
      }),
      this.prisma.run.count({ where: { workflowId } }),
    ]);

    const usageByRun = await this.aggregateTokenUsage(runs.map((r) => r.id));

    return {
      runs: runs.map((run) => ({
        ...run,
        durationMs: durationOf(run.startedAt, run.finishedAt),
        tokenUsage: usageByRun.get(run.id) ?? EMPTY_USAGE,
      })),
      total,
      limit,
      offset,
    };
  }

  async getRun(teamId: string, runId: string) {
    const run = await this.prisma.run.findUnique({
      where: { id: runId },
      include: {
        events: { orderBy: { timestamp: 'asc' } },
        workflow: { select: { teamId: true, name: true } },
      },
    });

    if (!run || run.workflow.teamId !== teamId) {
      throw new NotFoundException('Run not found');
    }

    const usageByRun = await this.aggregateTokenUsage([run.id]);

    return {
      ...run,
      durationMs: durationOf(run.startedAt, run.finishedAt),
      tokenUsage: usageByRun.get(run.id) ?? EMPTY_USAGE,
    };
  }

  /** Sums each run's TokenUsageLog rows (one per AgentNode call, since Prompt 12). */
  private async aggregateTokenUsage(
    runIds: string[],
  ): Promise<Map<string, AgentUsage>> {
    if (runIds.length === 0) return new Map();

    const grouped = await this.prisma.tokenUsageLog.groupBy({
      by: ['runId'],
      where: { runId: { in: runIds } },
      _sum: { promptTokens: true, completionTokens: true, totalTokens: true },
    });

    return new Map(
      grouped.map((g) => [
        g.runId,
        {
          promptTokens: g._sum.promptTokens ?? 0,
          completionTokens: g._sum.completionTokens ?? 0,
          totalTokens: g._sum.totalTokens ?? 0,
        },
      ]),
    );
  }

  async resumeRun(teamId: string, runId: string, dto: ResumeRunDto) {
    const run = await this.prisma.run.findUnique({
      where: { id: runId },
      include: { workflow: true },
    });

    if (!run || run.workflow.teamId !== teamId) {
      throw new NotFoundException('Run not found');
    }
    if (run.status !== 'waiting_human') {
      throw new BadRequestException('Run is not waiting for human review');
    }
    if (dto.decision === 'edit' && !dto.editedContent?.trim()) {
      throw new BadRequestException(
        'editedContent is required when decision is "edit"',
      );
    }

    const nodeId = run.pendingReviewNodeId!;
    const outputContent =
      dto.decision === 'reject'
        ? null
        : dto.decision === 'edit'
          ? dto.editedContent!
          : (run.pendingReviewInput ?? '');

    await this.prisma.runEvent.create({
      data: {
        runId,
        nodeId,
        eventType: 'node.completed',
        payload: {
          decision: dto.decision,
          output: outputContent,
        } as Prisma.InputJsonValue,
      },
    });

    const graph = run.workflow.graphJson as unknown as WorkflowGraph;
    const continuation: Activation[] =
      outputContent !== null
        ? graph.edges
            .filter((e) => e.source === nodeId)
            .map((e) => ({ nodeId: e.target, input: outputContent }))
        : [];

    const paused = (run.pausedState as unknown as PausedState) ?? {
      queue: [],
      aggregatorBuffers: {},
      iterations: 0,
    };
    const nextState: PausedState = {
      ...paused,
      queue: [...paused.queue, ...continuation],
    };

    await this.prisma.run.update({
      where: { id: runId },
      data: {
        status: 'running',
        pendingReviewNodeId: null,
        pendingReviewInput: null,
        pausedState: nextState as unknown as Prisma.InputJsonValue,
      },
    });

    await this.executionQueue.add('run', { runId });

    return { success: true };
  }
}

function durationOf(startedAt: Date, finishedAt: Date | null): number | null {
  return finishedAt ? finishedAt.getTime() - startedAt.getTime() : null;
}

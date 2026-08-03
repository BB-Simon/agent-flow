import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { WorkflowsService } from '../workflows/workflows.service';
import { StartRunDto } from './dto/start-run.dto';
import { ExecutionJobData, WorkflowGraph } from './execution.types';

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

    return run;
  }
}

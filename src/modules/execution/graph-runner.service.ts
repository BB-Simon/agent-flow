import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentsService } from '../agents/agents.service';
import {
  GraphEdge,
  GraphNode,
  RouterBranch,
  WorkflowGraph,
} from './execution.types';

const DEFAULT_MAX_ITERATIONS = 50;

interface Activation {
  nodeId: string;
  input: string;
}

interface NodeResult {
  status: 'ok' | 'waiting';
  output?: string;
  nextNodeIds: string[];
  eventPayload?: Record<string, unknown>;
}

@Injectable()
export class GraphRunnerService {
  private readonly logger = new Logger(GraphRunnerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentsService: AgentsService,
  ) {}

  async run(runId: string): Promise<void> {
    const run = await this.prisma.run.findUniqueOrThrow({
      where: { id: runId },
      include: { workflow: true },
    });

    const graph = run.workflow.graphJson as unknown as WorkflowGraph;
    const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
    const maxIterations = graph.config?.maxIterations ?? DEFAULT_MAX_ITERATIONS;

    await this.prisma.run.update({
      where: { id: runId },
      data: { status: 'running' },
    });

    const queue: Activation[] = graph.nodes
      .filter((n) => n.type === 'InputNode')
      .map((n) => ({ nodeId: n.id, input: run.input ?? '' }));

    const aggregatorBuffers = new Map<string, string[]>();
    let iterations = 0;

    while (queue.length > 0) {
      iterations += 1;
      if (iterations > maxIterations) {
        await this.logEvent(runId, 'system', 'node.error', {
          message: `Max iteration limit (${maxIterations}) exceeded`,
        });
        await this.finishRun(runId, 'failed');
        return;
      }

      const activation = queue.shift()!;
      const node = nodesById.get(activation.nodeId);
      if (!node) {
        this.logger.warn(
          `Run ${runId}: activation references unknown node "${activation.nodeId}"`,
        );
        continue;
      }

      const alreadyBuffering =
        node.type === 'AggregatorNode' &&
        (aggregatorBuffers.get(node.id)?.length ?? 0) > 0;
      if (!alreadyBuffering) {
        await this.logEvent(runId, node.id, 'node.started', {
          type: node.type,
        });
      }

      try {
        const result = await this.executeNode(
          node,
          activation.input,
          graph,
          aggregatorBuffers,
        );

        if (result.status === 'waiting') {
          continue;
        }

        await this.logEvent(
          runId,
          node.id,
          'node.completed',
          result.eventPayload ?? {},
        );

        for (const nextNodeId of result.nextNodeIds) {
          queue.push({ nodeId: nextNodeId, input: result.output ?? '' });
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        await this.logEvent(runId, node.id, 'node.error', { message });
        await this.finishRun(runId, 'failed');
        return;
      }
    }

    await this.finishRun(runId, 'completed');
  }

  private async executeNode(
    node: GraphNode,
    input: string,
    graph: WorkflowGraph,
    aggregatorBuffers: Map<string, string[]>,
  ): Promise<NodeResult> {
    switch (node.type) {
      case 'InputNode':
      case 'OutputNode':
        return {
          status: 'ok',
          output: input,
          nextNodeIds: this.outgoing(graph, node.id),
          eventPayload: { output: input },
        };

      case 'AgentNode': {
        const data = (node.data ?? {}) as {
          systemPrompt?: string;
          model?: string;
          temperature?: number;
        };
        const result = await this.agentsService.streamCompletion(
          {
            systemPrompt: data.systemPrompt ?? '',
            model: data.model ?? '',
            temperature: data.temperature,
          },
          [{ role: 'user', content: input }],
        );
        return {
          status: 'ok',
          output: result.content,
          nextNodeIds: this.outgoing(graph, node.id),
          eventPayload: { output: result.content, usage: result.usage },
        };
      }

      case 'RouterNode': {
        const data = (node.data ?? {}) as {
          branches?: RouterBranch[];
          defaultTargetNodeId?: string;
        };
        const branches = data.branches ?? [];
        const match = branches.find((b) =>
          input.toLowerCase().includes(b.when.toLowerCase()),
        );
        const targetNodeId = match?.targetNodeId ?? data.defaultTargetNodeId;

        if (!targetNodeId) {
          throw new Error(
            'RouterNode has no matching branch and no defaultTargetNodeId',
          );
        }
        if (
          !graph.edges.some(
            (e) => e.source === node.id && e.target === targetNodeId,
          )
        ) {
          throw new Error(
            `RouterNode target "${targetNodeId}" has no corresponding edge in the graph`,
          );
        }

        return {
          status: 'ok',
          output: input,
          nextNodeIds: [targetNodeId],
          eventPayload: { output: input, chosenTarget: targetNodeId },
        };
      }

      case 'AggregatorNode': {
        const buffer = aggregatorBuffers.get(node.id) ?? [];
        buffer.push(input);
        aggregatorBuffers.set(node.id, buffer);

        const requiredInputs =
          new Set(
            graph.edges
              .filter((e) => e.target === node.id)
              .map((e) => e.source),
          ).size || 1;

        if (buffer.length < requiredInputs) {
          return { status: 'waiting', nextNodeIds: [] };
        }

        const merged = buffer.join('\n---\n');
        aggregatorBuffers.set(node.id, []);
        return {
          status: 'ok',
          output: merged,
          nextNodeIds: this.outgoing(graph, node.id),
          eventPayload: { output: merged, mergedCount: buffer.length },
        };
      }

      case 'ToolNode':
      case 'HumanReviewNode':
        throw new Error(`${node.type} execution is not yet implemented`);

      default:
        throw new Error(`Unknown node type "${node.type}"`);
    }
  }

  private outgoing(graph: WorkflowGraph, nodeId: string): string[] {
    return graph.edges
      .filter((e: GraphEdge) => e.source === nodeId)
      .map((e) => e.target);
  }

  private async logEvent(
    runId: string,
    nodeId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ) {
    await this.prisma.runEvent.create({
      data: {
        runId,
        nodeId,
        eventType,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  }

  private async finishRun(runId: string, status: 'completed' | 'failed') {
    await this.prisma.run.update({
      where: { id: runId },
      data: { status, finishedAt: new Date() },
    });
  }
}

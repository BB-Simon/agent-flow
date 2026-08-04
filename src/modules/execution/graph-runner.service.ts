import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { ToolDefinition, ToolExecutor } from '../agents/agents.types';
import { AgentsService } from '../agents/agents.service';
import {
  ResolvedTool,
  ToolsResolverService,
} from '../agents/tools/tools-resolver.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ExecutionGateway } from '../websocket/execution.gateway';
import {
  Activation,
  GraphEdge,
  GraphNode,
  PausedState,
  RouterBranch,
  WorkflowGraph,
} from './execution.types';

const DEFAULT_MAX_ITERATIONS = 50;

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
    private readonly toolsResolver: ToolsResolverService,
    private readonly executionGateway: ExecutionGateway,
    private readonly notificationsService: NotificationsService,
  ) {}

  async run(runId: string): Promise<void> {
    const run = await this.prisma.run.findUniqueOrThrow({
      where: { id: runId },
      include: { workflow: true },
    });

    const graph = run.workflow.graphJson as unknown as WorkflowGraph;
    const teamId = run.workflow.teamId;
    const workflowId = run.workflowId;
    const workflowName = run.workflow.name;
    const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
    const maxIterations = graph.config?.maxIterations ?? DEFAULT_MAX_ITERATIONS;

    await this.prisma.run.update({
      where: { id: runId },
      data: { status: 'running' },
    });

    const paused = run.pausedState as unknown as PausedState | null;
    const queue: Activation[] = paused
      ? paused.queue
      : graph.nodes
          .filter((n) => n.type === 'InputNode')
          .map((n) => ({ nodeId: n.id, input: run.input ?? '' }));
    const aggregatorBuffers = paused
      ? new Map(Object.entries(paused.aggregatorBuffers))
      : new Map<string, string[]>();
    let iterations = paused?.iterations ?? 0;

    while (queue.length > 0) {
      iterations += 1;
      if (iterations > maxIterations) {
        await this.logEvent(runId, 'system', 'node.error', {
          message: `Max iteration limit (${maxIterations}) exceeded`,
        });
        await this.finishRun(runId, 'failed', workflowId, teamId, workflowName);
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

      if (node.type === 'HumanReviewNode') {
        await this.pauseForHumanReview(
          runId,
          node.id,
          activation.input,
          queue,
          aggregatorBuffers,
          iterations,
          teamId,
          workflowName,
        );
        return;
      }

      try {
        const result = await this.executeNode(
          node,
          activation.input,
          graph,
          nodesById,
          aggregatorBuffers,
          runId,
          teamId,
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
        await this.finishRun(runId, 'failed', workflowId, teamId, workflowName);
        return;
      }
    }

    await this.finishRun(runId, 'completed', workflowId, teamId, workflowName);
  }

  /**
   * Persists everything needed to resume this run later (possibly in a
   * different worker), marks it waiting_human, and notifies any subscribed
   * clients. The run's BullMQ job simply returns after this — it's not a
   * failure, the graph is just paused pending a human decision.
   */
  private async pauseForHumanReview(
    runId: string,
    nodeId: string,
    input: string,
    remainingQueue: Activation[],
    aggregatorBuffers: Map<string, string[]>,
    iterations: number,
    teamId: string,
    workflowName: string,
  ) {
    const pausedState: PausedState = {
      queue: remainingQueue,
      aggregatorBuffers: Object.fromEntries(aggregatorBuffers),
      iterations,
    };

    await this.prisma.run.update({
      where: { id: runId },
      data: {
        status: 'waiting_human',
        pendingReviewNodeId: nodeId,
        pendingReviewInput: input,
        pausedState: pausedState as unknown as Prisma.InputJsonValue,
      },
    });

    this.executionGateway.emitToRun(runId, 'run.waiting_human', {
      runId,
      nodeId,
      input,
    });

    await this.notificationsService.notifyHumanReviewNeeded(
      runId,
      teamId,
      workflowName,
      nodeId,
    );
  }

  private async executeNode(
    node: GraphNode,
    input: string,
    graph: WorkflowGraph,
    nodesById: Map<string, GraphNode>,
    aggregatorBuffers: Map<string, string[]>,
    runId: string,
    teamId: string,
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
        const { tools, executeTool } = await this.buildToolset(
          graph,
          nodesById,
          node.id,
          teamId,
          runId,
        );

        const model = data.model ?? '';
        const result = await this.agentsService.streamCompletion(
          {
            systemPrompt: data.systemPrompt ?? '',
            model,
            temperature: data.temperature,
          },
          [{ role: 'user', content: input }],
          (delta) =>
            this.logEvent(runId, node.id, 'node.token', { token: delta }),
          tools,
          executeTool,
        );

        await this.prisma.tokenUsageLog.create({
          data: {
            teamId,
            runId,
            nodeId: node.id,
            model,
            promptTokens: result.usage.promptTokens,
            completionTokens: result.usage.completionTokens,
            totalTokens: result.usage.totalTokens,
          },
        });

        return {
          status: 'ok',
          output: result.content,
          nextNodeIds: this.sequentialOutgoing(graph, node.id, nodesById),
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
        throw new Error(
          `ToolNode "${node.id}" was reached in the message flow directly. Tools must be attached ` +
            'to an AgentNode via an edge, not wired into the sequential path.',
        );

      case 'HumanReviewNode':
        // Handled before executeNode is ever called (see run()); reaching
        // this is a bug, not a user-facing config error.
        throw new Error(
          `HumanReviewNode "${node.id}" reached executeNode unexpectedly`,
        );

      default:
        throw new Error(`Unknown node type "${node.type}"`);
    }
  }

  /**
   * A ToolNode reachable from an AgentNode via an outgoing edge is treated
   * as a tool that agent has access to for this call, not a sequential
   * next step — so it's resolved into an OpenAI tool definition + executor
   * here rather than queued like a normal downstream node.
   */
  private async buildToolset(
    graph: WorkflowGraph,
    nodesById: Map<string, GraphNode>,
    agentNodeId: string,
    teamId: string,
    runId: string,
  ): Promise<{
    tools: ToolDefinition[] | undefined;
    executeTool: ToolExecutor | undefined;
  }> {
    const toolNodes = graph.edges
      .filter((e) => e.source === agentNodeId)
      .map((e) => nodesById.get(e.target))
      .filter((n): n is GraphNode => !!n && n.type === 'ToolNode');

    if (toolNodes.length === 0) {
      return { tools: undefined, executeTool: undefined };
    }

    const resolved = new Map<string, ResolvedTool & { nodeId: string }>();
    for (const toolNode of toolNodes) {
      try {
        const tool = await this.toolsResolver.resolve(toolNode, teamId);
        resolved.set(tool.name, { ...tool, nodeId: toolNode.id });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        await this.logEvent(runId, toolNode.id, 'node.error', { message });
      }
    }

    const tools = Array.from(resolved.values()).map((r) => r.definition);

    const executeTool: ToolExecutor = async (toolName, args) => {
      const tool = resolved.get(toolName);
      if (!tool) {
        await this.logEvent(runId, agentNodeId, 'node.tool_call', {
          toolName,
          arguments: args,
          error: 'Unknown tool',
        });
        return `Error: tool "${toolName}" is not available`;
      }
      try {
        const result = await tool.execute(args);
        await this.logEvent(runId, tool.nodeId, 'node.tool_call', {
          toolName,
          arguments: args,
          result,
        });
        return result;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        await this.logEvent(runId, tool.nodeId, 'node.tool_call', {
          toolName,
          arguments: args,
          error: message,
        });
        return `Error calling tool "${toolName}": ${message}`;
      }
    };

    return { tools, executeTool };
  }

  private outgoing(graph: WorkflowGraph, nodeId: string): string[] {
    return graph.edges
      .filter((e: GraphEdge) => e.source === nodeId)
      .map((e) => e.target);
  }

  private sequentialOutgoing(
    graph: WorkflowGraph,
    nodeId: string,
    nodesById: Map<string, GraphNode>,
  ): string[] {
    return graph.edges
      .filter((e) => e.source === nodeId)
      .map((e) => e.target)
      .filter((targetId) => nodesById.get(targetId)?.type !== 'ToolNode');
  }

  private async logEvent(
    runId: string,
    nodeId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ) {
    const event = await this.prisma.runEvent.create({
      data: {
        runId,
        nodeId,
        eventType,
        payload: payload as Prisma.InputJsonValue,
      },
    });
    this.executionGateway.emitRunEvent(runId, event);
  }

  private async finishRun(
    runId: string,
    status: 'completed' | 'failed',
    workflowId: string,
    teamId: string,
    workflowName: string,
  ) {
    await this.prisma.run.update({
      where: { id: runId },
      data: { status, finishedAt: new Date() },
    });

    if (status === 'completed') {
      await this.notificationsService.notifyRunCompleted(
        runId,
        teamId,
        workflowName,
      );
    } else {
      await this.notificationsService.notifyRunFailed(
        runId,
        workflowId,
        teamId,
        workflowName,
      );
    }
  }
}

export interface GraphNode {
  id: string;
  type: string;
  data?: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

export interface WorkflowGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  config?: {
    maxIterations?: number;
  };
}

export interface RouterBranch {
  when: string;
  targetNodeId: string;
}

export interface ExecutionJobData {
  runId: string;
}

export interface Activation {
  nodeId: string;
  input: string;
}

/**
 * Serialized continuation state for a paused (waiting_human) run: what's
 * still queued and each AggregatorNode's partial buffer, plus the running
 * iteration count so the max-iteration guard stays continuous across the
 * pause. Written when a HumanReviewNode pauses the run, read (and cleared)
 * when it's resumed — possibly by a different worker process/BullMQ job.
 */
export interface PausedState {
  queue: Activation[];
  aggregatorBuffers: Record<string, string[]>;
  iterations: number;
}

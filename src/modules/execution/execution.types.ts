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

interface GraphNode {
  id?: unknown;
  type?: unknown;
  data?: unknown;
}

interface GraphEdge {
  id?: unknown;
  source?: unknown;
  target?: unknown;
}

interface Graph {
  nodes?: unknown;
  edges?: unknown;
}

const AGENT_NODE_TYPE = 'AgentNode';

/**
 * Structural + semantic checks on a saved workflow graph. Returns a list of
 * human-readable error messages; an empty list means the graph is valid.
 */
export function validateWorkflowGraph(graphJson: unknown): string[] {
  const errors: string[] = [];
  const graph = graphJson as Graph;

  if (
    !graph ||
    typeof graph !== 'object' ||
    !Array.isArray(graph.nodes) ||
    !Array.isArray(graph.edges)
  ) {
    return ['graphJson must be an object with "nodes" and "edges" arrays'];
  }

  const nodes = graph.nodes as GraphNode[];
  const edges = graph.edges as GraphEdge[];

  const seenIds = new Set<string>();
  const nodeIds = new Set<string>();
  for (const node of nodes) {
    if (typeof node.id !== 'string' || node.id.length === 0) {
      errors.push('Every node must have a non-empty string "id"');
      continue;
    }
    if (seenIds.has(node.id)) {
      errors.push(`Duplicate node id "${node.id}"`);
    }
    seenIds.add(node.id);
    nodeIds.add(node.id);
  }

  const connected = new Set<string>();
  for (const edge of edges) {
    if (typeof edge.source !== 'string' || typeof edge.target !== 'string') {
      errors.push(
        `Edge "${String(edge.id)}" must have string "source" and "target"`,
      );
      continue;
    }
    if (!nodeIds.has(edge.source)) {
      errors.push(
        `Edge "${String(edge.id)}" references unknown source node "${edge.source}"`,
      );
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(
        `Edge "${String(edge.id)}" references unknown target node "${edge.target}"`,
      );
    }
    connected.add(edge.source);
    connected.add(edge.target);
  }

  if (nodes.length > 1) {
    for (const node of nodes) {
      if (typeof node.id === 'string' && !connected.has(node.id)) {
        errors.push(
          `Node "${node.id}" is disconnected from the rest of the graph`,
        );
      }
    }
  }

  for (const node of nodes) {
    if (node.type !== AGENT_NODE_TYPE || typeof node.id !== 'string') continue;
    const data = (node.data ?? {}) as Record<string, unknown>;
    const missing: string[] = [];
    if (
      typeof data.systemPrompt !== 'string' ||
      data.systemPrompt.trim().length === 0
    ) {
      missing.push('systemPrompt');
    }
    if (typeof data.model !== 'string' || data.model.trim().length === 0) {
      missing.push('model');
    }
    if (missing.length > 0) {
      errors.push(
        `AgentNode "${node.id}" is missing required config: ${missing.join(', ')}`,
      );
    }
  }

  return errors;
}

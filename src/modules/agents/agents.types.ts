export interface AgentConfig {
  systemPrompt: string;
  model: string;
  temperature?: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AgentUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AgentCompletionResult {
  content: string;
  usage: AgentUsage;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/**
 * Executes a tool the model requested and returns the string to feed back
 * as that tool call's result. Should not throw — callers are expected to
 * catch their own tool errors and return a descriptive string instead, so
 * the model can see what went wrong and react.
 */
export type ToolExecutor = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<string>;

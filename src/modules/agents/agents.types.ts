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

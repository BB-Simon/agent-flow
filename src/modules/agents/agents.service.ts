import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import {
  AgentCompletionResult,
  AgentConfig,
  ChatMessage,
} from './agents.types';

@Injectable()
export class AgentsService {
  private readonly logger = new Logger(AgentsService.name);
  private readonly openai: OpenAI;

  constructor(private readonly config: ConfigService) {
    this.openai = new OpenAI({
      apiKey: this.config.get<string>('OPENAI_API_KEY'),
    });
  }

  /**
   * Streams a single agent completion. `onToken` is invoked with each text
   * delta as it arrives; the returned promise resolves once the stream ends
   * with the full content and captured token usage for the call.
   */
  async streamCompletion(
    agentConfig: AgentConfig,
    messages: ChatMessage[],
    onToken?: (delta: string) => void,
  ): Promise<AgentCompletionResult> {
    const stream = await this.openai.chat.completions.create({
      model: agentConfig.model,
      temperature: agentConfig.temperature,
      messages: [
        { role: 'system', content: agentConfig.systemPrompt },
        ...messages,
      ],
      stream: true,
      stream_options: { include_usage: true },
    });

    let content = '';
    const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) {
        content += delta;
        onToken?.(delta);
      }
      if (chunk.usage) {
        usage.promptTokens = chunk.usage.prompt_tokens;
        usage.completionTokens = chunk.usage.completion_tokens;
        usage.totalTokens = chunk.usage.total_tokens;
      }
    }

    this.logger.log(
      `Agent call complete: model=${agentConfig.model} usage=${JSON.stringify(usage)}`,
    );

    return { content, usage };
  }
}

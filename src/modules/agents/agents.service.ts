import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import {
  AgentCompletionResult,
  AgentConfig,
  AgentUsage,
  ChatMessage,
  ToolDefinition,
  ToolExecutor,
} from './agents.types';

const MAX_TOOL_ROUNDS = 5;

interface StreamRoundResult {
  content: string;
  usage: AgentUsage;
  finishReason: string | null;
  toolCalls: { id: string; name: string; arguments: string }[];
}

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
   * Streams a single agent completion. `onToken` is awaited for each text
   * delta as it arrives (so a caller can persist/broadcast it before the
   * next chunk is processed). When `tools`/`executeTool` are provided, this
   * runs the full agentic tool-calling loop (call model -> execute requested
   * tools -> feed results back -> call model again) up to MAX_TOOL_ROUNDS
   * rounds; without them it behaves exactly as a single completion call.
   */
  async streamCompletion(
    agentConfig: AgentConfig,
    messages: ChatMessage[],
    onToken?: (delta: string) => void | Promise<void>,
    tools?: ToolDefinition[],
    executeTool?: ToolExecutor,
  ): Promise<AgentCompletionResult> {
    const conversation: ChatCompletionMessageParam[] = [
      { role: 'system', content: agentConfig.systemPrompt },
      ...messages,
    ];

    const totalUsage: AgentUsage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    let lastContent = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const roundResult = await this.runOneRound(
        agentConfig,
        conversation,
        tools,
        onToken,
      );
      totalUsage.promptTokens += roundResult.usage.promptTokens;
      totalUsage.completionTokens += roundResult.usage.completionTokens;
      totalUsage.totalTokens += roundResult.usage.totalTokens;
      lastContent = roundResult.content;

      const hasToolCalls = roundResult.toolCalls.length > 0;
      if (!hasToolCalls || !tools?.length || !executeTool) {
        break;
      }

      conversation.push({
        role: 'assistant',
        content: roundResult.content || null,
        tool_calls: roundResult.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments },
        })),
      });

      for (const toolCall of roundResult.toolCalls) {
        const args = this.safeParseArgs(toolCall.arguments);
        const result = await executeTool(toolCall.name, args);
        conversation.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result,
        });
      }
    }

    this.logger.log(
      `Agent call complete: model=${agentConfig.model} usage=${JSON.stringify(totalUsage)}`,
    );

    return { content: lastContent, usage: totalUsage };
  }

  private safeParseArgs(raw: string): Record<string, unknown> {
    try {
      const parsed: unknown = raw.trim().length > 0 ? JSON.parse(raw) : {};
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private async runOneRound(
    agentConfig: AgentConfig,
    conversation: ChatCompletionMessageParam[],
    tools: ToolDefinition[] | undefined,
    onToken?: (delta: string) => void | Promise<void>,
  ): Promise<StreamRoundResult> {
    const stream = await this.openai.chat.completions.create({
      model: agentConfig.model,
      temperature: agentConfig.temperature,
      messages: conversation,
      stream: true,
      stream_options: { include_usage: true },
      ...(tools?.length ? { tools, tool_choice: 'auto' as const } : {}),
    });

    let content = '';
    let finishReason: string | null = null;
    const usage: AgentUsage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    const toolCallAccumulators = new Map<
      number,
      { id: string; name: string; arguments: string }
    >();

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      const delta = choice?.delta;

      if (delta?.content) {
        content += delta.content;
        await onToken?.(delta.content);
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const acc = toolCallAccumulators.get(tc.index) ?? {
            id: '',
            name: '',
            arguments: '',
          };
          if (tc.id) acc.id = tc.id;
          if (tc.function?.name) acc.name += tc.function.name;
          if (tc.function?.arguments) acc.arguments += tc.function.arguments;
          toolCallAccumulators.set(tc.index, acc);
        }
      }

      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
      }

      if (chunk.usage) {
        usage.promptTokens = chunk.usage.prompt_tokens;
        usage.completionTokens = chunk.usage.completion_tokens;
        usage.totalTokens = chunk.usage.total_tokens;
      }
    }

    return {
      content,
      usage,
      finishReason,
      toolCalls: Array.from(toolCallAccumulators.values()).filter(
        (tc) => tc.id && tc.name,
      ),
    };
  }
}

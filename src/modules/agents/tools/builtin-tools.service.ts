import { Injectable } from '@nestjs/common';
import { ToolDefinition } from '../agents.types';
import { evaluateArithmetic } from './safe-math.util';
import { assertPublicHttpUrl } from './ssrf-guard.util';

export type BuiltInToolName =
  'web_search' | 'calculator' | 'http_request' | 'date_time';

const BUILT_IN_TOOL_NAMES: BuiltInToolName[] = [
  'web_search',
  'calculator',
  'http_request',
  'date_time',
];

const DEFINITIONS: Record<BuiltInToolName, ToolDefinition> = {
  web_search: {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Search the web for a query and return a brief summary of results.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The search query' },
        },
        required: ['query'],
      },
    },
  },
  calculator: {
    type: 'function',
    function: {
      name: 'calculator',
      description:
        'Evaluate a numeric arithmetic expression (+ - * / % ^ and parentheses).',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'e.g. "(2 + 3) * 4"' },
        },
        required: ['expression'],
      },
    },
  },
  http_request: {
    type: 'function',
    function: {
      name: 'http_request',
      description:
        'Make an HTTP GET or POST request to a public URL and return the response body.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'A public http(s) URL' },
          method: { type: 'string', enum: ['GET', 'POST'], default: 'GET' },
          body: {
            type: 'string',
            description: 'Request body for POST, sent as-is',
          },
        },
        required: ['url'],
      },
    },
  },
  date_time: {
    type: 'function',
    function: {
      name: 'date_time',
      description:
        'Get the current date and time, optionally in a given IANA timezone.',
      parameters: {
        type: 'object',
        properties: {
          timezone: {
            type: 'string',
            description: 'e.g. "America/New_York"; defaults to UTC',
          },
        },
      },
    },
  },
};

@Injectable()
export class BuiltInToolsService {
  isBuiltIn(name: string): name is BuiltInToolName {
    return (BUILT_IN_TOOL_NAMES as string[]).includes(name);
  }

  getDefinition(name: BuiltInToolName): ToolDefinition {
    return DEFINITIONS[name];
  }

  async execute(
    name: BuiltInToolName,
    args: Record<string, unknown>,
  ): Promise<string> {
    switch (name) {
      case 'web_search':
        return this.webSearch(String(args.query ?? ''));
      case 'calculator':
        return this.calculator(String(args.expression ?? ''));
      case 'http_request':
        return this.httpRequest(args);
      case 'date_time':
        return this.dateTime(args.timezone ? String(args.timezone) : undefined);
    }
  }

  private async webSearch(query: string): Promise<string> {
    if (!query.trim()) {
      throw new Error('query is required');
    }
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      throw new Error(`Search request failed with status ${res.status}`);
    }
    const data = (await res.json()) as {
      AbstractText?: string;
      Heading?: string;
      RelatedTopics?: { Text?: string }[];
    };

    const parts: string[] = [];
    if (data.AbstractText) parts.push(data.AbstractText);
    for (const topic of data.RelatedTopics?.slice(0, 3) ?? []) {
      if (topic.Text) parts.push(topic.Text);
    }
    return parts.length > 0
      ? parts.join('\n')
      : `No summary results found for "${query}".`;
  }

  private calculator(expression: string): string {
    if (!expression.trim()) {
      throw new Error('expression is required');
    }
    return String(evaluateArithmetic(expression));
  }

  private async httpRequest(args: Record<string, unknown>): Promise<string> {
    const rawUrl = String(args.url ?? '');
    const method = args.method === 'POST' ? 'POST' : 'GET';
    const url = assertPublicHttpUrl(rawUrl);

    const res = await fetch(url, {
      method,
      headers:
        method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body:
        method === 'POST' && args.body !== undefined
          ? String(args.body)
          : undefined,
      signal: AbortSignal.timeout(15_000),
    });

    const text = await res.text();
    const truncated =
      text.length > 4000 ? `${text.slice(0, 4000)}... [truncated]` : text;
    return `HTTP ${res.status}\n${truncated}`;
  }

  private dateTime(timezone?: string): string {
    try {
      return new Intl.DateTimeFormat('en-US', {
        dateStyle: 'full',
        timeStyle: 'long',
        timeZone: timezone || 'UTC',
      }).format(new Date());
    } catch {
      throw new Error(`Unknown timezone "${timezone}"`);
    }
  }
}

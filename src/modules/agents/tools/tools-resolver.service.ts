import { Injectable } from '@nestjs/common';
import { ToolDefinition } from '../agents.types';
import { BuiltInToolsService } from './builtin-tools.service';
import { CustomToolsService } from './custom-tools.service';

export interface ResolvedTool {
  name: string;
  definition: ToolDefinition;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

interface ToolNodeLike {
  id: string;
  data?: Record<string, unknown>;
}

/**
 * Turns a ToolNode's config into something the agentic tool-calling loop
 * can call directly, regardless of whether it's a built-in tool or a
 * team-defined webhook.
 */
@Injectable()
export class ToolsResolverService {
  constructor(
    private readonly builtInTools: BuiltInToolsService,
    private readonly customTools: CustomToolsService,
  ) {}

  async resolve(toolNode: ToolNodeLike, teamId: string): Promise<ResolvedTool> {
    const data = (toolNode.data ?? {}) as {
      kind?: string;
      builtInTool?: string;
      customToolId?: string;
    };

    if (data.kind === 'built-in') {
      if (!data.builtInTool || !this.builtInTools.isBuiltIn(data.builtInTool)) {
        throw new Error(
          `ToolNode "${toolNode.id}" has an invalid or missing "builtInTool"`,
        );
      }
      const name = data.builtInTool;
      return {
        name,
        definition: this.builtInTools.getDefinition(name),
        execute: (args) => this.builtInTools.execute(name, args),
      };
    }

    if (data.kind === 'custom') {
      if (!data.customToolId) {
        throw new Error(`ToolNode "${toolNode.id}" has no "customToolId"`);
      }
      const tool = await this.customTools.findOne(teamId, data.customToolId);
      return {
        name: tool.name,
        definition: this.customTools.toDefinition(tool),
        execute: (args) => this.customTools.callWebhook(tool, args),
      };
    }

    throw new Error(
      `ToolNode "${toolNode.id}" has an invalid "kind" (expected "built-in" or "custom")`,
    );
  }
}

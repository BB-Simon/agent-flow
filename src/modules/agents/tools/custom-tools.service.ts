import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CustomTool, Prisma } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { ToolDefinition } from '../agents.types';
import { BuiltInToolsService } from './builtin-tools.service';
import { CreateCustomToolDto } from './dto/create-custom-tool.dto';
import { UpdateCustomToolDto } from './dto/update-custom-tool.dto';
import { assertPublicHttpUrl } from './ssrf-guard.util';

const RESPONSE_CHAR_LIMIT = 4000;

@Injectable()
export class CustomToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly builtInTools: BuiltInToolsService,
  ) {}

  private assertNotReservedName(name: string) {
    if (this.builtInTools.isBuiltIn(name)) {
      throw new BadRequestException(
        `"${name}" is a reserved built-in tool name`,
      );
    }
  }

  async create(teamId: string, dto: CreateCustomToolDto) {
    this.assertNotReservedName(dto.name);
    const existing = await this.prisma.customTool.findUnique({
      where: { teamId_name: { teamId, name: dto.name } },
    });
    if (existing) {
      throw new ConflictException(
        'A tool with this name already exists for your team',
      );
    }

    return this.prisma.customTool.create({
      data: {
        teamId,
        name: dto.name,
        description: dto.description,
        parameters: dto.parameters as Prisma.InputJsonValue,
        webhookUrl: dto.webhookUrl,
      },
    });
  }

  findAll(teamId: string) {
    return this.prisma.customTool.findMany({
      where: { teamId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(teamId: string, id: string) {
    const tool = await this.prisma.customTool.findFirst({
      where: { id, teamId },
    });
    if (!tool) {
      throw new NotFoundException('Tool not found');
    }
    return tool;
  }

  async update(teamId: string, id: string, dto: UpdateCustomToolDto) {
    await this.findOne(teamId, id);
    if (dto.name) {
      this.assertNotReservedName(dto.name);
    }

    return this.prisma.customTool.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.parameters !== undefined
          ? { parameters: dto.parameters as Prisma.InputJsonValue }
          : {}),
        ...(dto.webhookUrl !== undefined ? { webhookUrl: dto.webhookUrl } : {}),
      },
    });
  }

  async remove(teamId: string, id: string) {
    await this.findOne(teamId, id);
    await this.prisma.customTool.delete({ where: { id } });
  }

  toDefinition(tool: CustomTool): ToolDefinition {
    return {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as Record<string, unknown>,
      },
    };
  }

  async callWebhook(
    tool: CustomTool,
    args: Record<string, unknown>,
  ): Promise<string> {
    const url = assertPublicHttpUrl(tool.webhookUrl);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(15_000),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `Webhook responded with status ${res.status}: ${text.slice(0, 500)}`,
      );
    }
    return text.length > RESPONSE_CHAR_LIMIT
      ? `${text.slice(0, RESPONSE_CHAR_LIMIT)}... [truncated]`
      : text;
  }
}

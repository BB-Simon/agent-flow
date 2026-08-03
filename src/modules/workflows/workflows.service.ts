import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { validateWorkflowGraph } from './workflow-graph.validator';

const MAX_VERSIONS_PER_WORKFLOW = 10;

@Injectable()
export class WorkflowsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertValidGraph(graphJson: unknown) {
    const errors = validateWorkflowGraph(graphJson);
    if (errors.length > 0) {
      throw new BadRequestException({
        message: 'Invalid workflow graph',
        errors,
      });
    }
  }

  private async pruneVersions(
    tx: Prisma.TransactionClient,
    workflowId: string,
  ) {
    const stale = await tx.workflowVersion.findMany({
      where: { workflowId },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      skip: MAX_VERSIONS_PER_WORKFLOW,
    });
    if (stale.length > 0) {
      await tx.workflowVersion.deleteMany({
        where: { id: { in: stale.map((v) => v.id) } },
      });
    }
  }

  create(teamId: string, dto: CreateWorkflowDto) {
    this.assertValidGraph(dto.graphJson);
    return this.prisma.workflow.create({
      data: {
        name: dto.name,
        graphJson: dto.graphJson as Prisma.InputJsonValue,
        teamId,
      },
    });
  }

  findAll(teamId: string) {
    return this.prisma.workflow.findMany({
      where: { teamId },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findOne(teamId: string, id: string) {
    const workflow = await this.prisma.workflow.findFirst({
      where: { id, teamId },
    });
    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }
    return workflow;
  }

  async update(teamId: string, id: string, dto: UpdateWorkflowDto) {
    const workflow = await this.findOne(teamId, id);

    if (dto.graphJson !== undefined) {
      this.assertValidGraph(dto.graphJson);
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.graphJson !== undefined) {
        await tx.workflowVersion.create({
          data: {
            workflowId: id,
            graphJson: workflow.graphJson as Prisma.InputJsonValue,
          },
        });
        await this.pruneVersions(tx, id);
      }

      return tx.workflow.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.graphJson !== undefined
            ? { graphJson: dto.graphJson as Prisma.InputJsonValue }
            : {}),
        },
      });
    });
  }

  async remove(teamId: string, id: string) {
    await this.findOne(teamId, id);
    await this.prisma.workflow.delete({ where: { id } });
  }

  async listVersions(teamId: string, workflowId: string) {
    await this.findOne(teamId, workflowId);
    return this.prisma.workflowVersion.findMany({
      where: { workflowId },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async restoreVersion(teamId: string, workflowId: string, versionId: string) {
    const workflow = await this.findOne(teamId, workflowId);
    const version = await this.prisma.workflowVersion.findFirst({
      where: { id: versionId, workflowId },
    });
    if (!version) {
      throw new NotFoundException('Version not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.workflowVersion.create({
        data: {
          workflowId,
          graphJson: workflow.graphJson as Prisma.InputJsonValue,
        },
      });
      await this.pruneVersions(tx, workflowId);

      return tx.workflow.update({
        where: { id: workflowId },
        data: { graphJson: version.graphJson as Prisma.InputJsonValue },
      });
    });
  }
}

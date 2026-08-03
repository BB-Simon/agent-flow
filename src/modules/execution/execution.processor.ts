import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { ExecutionJobData } from './execution.types';
import { GraphRunnerService } from './graph-runner.service';

@Processor('execution')
export class ExecutionProcessor extends WorkerHost {
  private readonly logger = new Logger(ExecutionProcessor.name);

  constructor(
    private readonly graphRunner: GraphRunnerService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<ExecutionJobData>): Promise<void> {
    const { runId } = job.data;
    try {
      await this.graphRunner.run(runId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Run ${runId} crashed: ${message}`);
      await this.prisma.run.update({
        where: { id: runId },
        data: { status: 'failed', finishedAt: new Date() },
      });
      throw error;
    }
  }
}

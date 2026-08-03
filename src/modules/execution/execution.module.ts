import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { WorkflowsModule } from '../workflows/workflows.module';
import { ExecutionController } from './execution.controller';
import { ExecutionProcessor } from './execution.processor';
import { ExecutionService } from './execution.service';
import { GraphRunnerService } from './graph-runner.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: 'execution' }),
    WorkflowsModule,
    AgentsModule,
  ],
  controllers: [ExecutionController],
  providers: [ExecutionService, GraphRunnerService, ExecutionProcessor],
})
export class ExecutionModule {}

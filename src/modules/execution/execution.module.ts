import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkflowsModule } from '../workflows/workflows.module';
import { WebsocketModule } from '../websocket/websocket.module';
import { ExecutionController } from './execution.controller';
import { ExecutionProcessor } from './execution.processor';
import { ExecutionService } from './execution.service';
import { GraphRunnerService } from './graph-runner.service';
import { PublicExecutionController } from './public-execution.controller';

@Module({
  imports: [
    BullModule.registerQueue({ name: 'execution' }),
    WorkflowsModule,
    AgentsModule,
    WebsocketModule,
    NotificationsModule,
  ],
  controllers: [ExecutionController, PublicExecutionController],
  providers: [ExecutionService, GraphRunnerService, ExecutionProcessor],
})
export class ExecutionModule {}

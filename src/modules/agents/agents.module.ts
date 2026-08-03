import { Module } from '@nestjs/common';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { BuiltInToolsService } from './tools/builtin-tools.service';
import { CustomToolsController } from './tools/custom-tools.controller';
import { CustomToolsService } from './tools/custom-tools.service';
import { ToolsResolverService } from './tools/tools-resolver.service';

@Module({
  controllers: [AgentsController, CustomToolsController],
  providers: [
    AgentsService,
    BuiltInToolsService,
    CustomToolsService,
    ToolsResolverService,
  ],
  exports: [AgentsService, ToolsResolverService],
})
export class AgentsModule {}

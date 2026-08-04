import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentApiKey } from '../../common/decorators/current-api-key.decorator';
import { RequireApiKeyScope } from '../../common/decorators/api-key-scope.decorator';
import { PlanLimit } from '../../common/decorators/plan-limit.decorator';
import { ApiKeyContext, ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { StartRunDto } from './dto/start-run.dto';
import { ExecutionService } from './execution.service';

/**
 * Public, API-key-authenticated surface for triggering a workflow from an
 * external system — separate from ExecutionController's cookie/JWT-based
 * routes, since the auth mechanism (and therefore the guard stack) differs.
 */
@Controller('public/workflows')
@UseGuards(ApiKeyGuard, SubscriptionGuard)
export class PublicExecutionController {
  constructor(private readonly executionService: ExecutionService) {}

  @Post(':workflowId/runs')
  @RequireApiKeyScope('runs:trigger')
  @PlanLimit('runsPerMonth')
  triggerRun(
    @CurrentApiKey() apiKey: ApiKeyContext,
    @Param('workflowId') workflowId: string,
    @Body() dto: StartRunDto,
  ) {
    return this.executionService.startRun(apiKey.teamId, workflowId, dto);
  }
}

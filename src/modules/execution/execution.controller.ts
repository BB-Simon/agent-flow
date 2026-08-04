import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlanLimit } from '../../common/decorators/plan-limit.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { requireTeamId } from '../../common/utils/team.util';
import { JwtPayload } from '../auth/auth.constants';
import { ListRunsQueryDto } from './dto/list-runs-query.dto';
import { ResumeRunDto } from './dto/resume-run.dto';
import { StartRunDto } from './dto/start-run.dto';
import { ExecutionService } from './execution.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class ExecutionController {
  constructor(private readonly executionService: ExecutionService) {}

  @Post('workflows/:workflowId/runs')
  @UseGuards(SubscriptionGuard)
  @PlanLimit('runsPerMonth')
  startRun(
    @CurrentUser() user: JwtPayload,
    @Param('workflowId') workflowId: string,
    @Body() dto: StartRunDto,
  ) {
    return this.executionService.startRun(requireTeamId(user), workflowId, dto);
  }

  @Get('workflows/:workflowId/runs')
  listRuns(
    @CurrentUser() user: JwtPayload,
    @Param('workflowId') workflowId: string,
    @Query() query: ListRunsQueryDto,
  ) {
    return this.executionService.listRuns(
      requireTeamId(user),
      workflowId,
      query,
    );
  }

  @Get('runs/:id')
  getRun(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.executionService.getRun(requireTeamId(user), id);
  }

  @Get('runs/:id/export')
  async exportRun(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const run = await this.executionService.getRun(requireTeamId(user), id);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="run-${id}.json"`,
    );
    res.send(JSON.stringify(run, null, 2));
  }

  @Post('runs/:id/resume')
  @HttpCode(HttpStatus.OK)
  resumeRun(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: ResumeRunDto,
  ) {
    return this.executionService.resumeRun(requireTeamId(user), id, dto);
  }
}

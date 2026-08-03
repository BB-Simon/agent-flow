import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { requireTeamId } from '../../common/utils/team.util';
import { JwtPayload } from '../auth/auth.constants';
import { StartRunDto } from './dto/start-run.dto';
import { ExecutionService } from './execution.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class ExecutionController {
  constructor(private readonly executionService: ExecutionService) {}

  @Post('workflows/:workflowId/runs')
  startRun(
    @CurrentUser() user: JwtPayload,
    @Param('workflowId') workflowId: string,
    @Body() dto: StartRunDto,
  ) {
    return this.executionService.startRun(requireTeamId(user), workflowId, dto);
  }

  @Get('runs/:id')
  getRun(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.executionService.getRun(requireTeamId(user), id);
  }
}

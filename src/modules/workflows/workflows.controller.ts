import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlanLimit } from '../../common/decorators/plan-limit.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { requireTeamId } from '../../common/utils/team.util';
import { JwtPayload } from '../auth/auth.constants';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { WorkflowsService } from './workflows.service';

@Controller('workflows')
@UseGuards(JwtAuthGuard)
export class WorkflowsController {
  constructor(private readonly workflowsService: WorkflowsService) {}

  @Post()
  @UseGuards(SubscriptionGuard)
  @PlanLimit('workflows')
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateWorkflowDto) {
    return this.workflowsService.create(requireTeamId(user), dto);
  }

  @Get()
  findAll(@CurrentUser() user: JwtPayload) {
    return this.workflowsService.findAll(requireTeamId(user));
  }

  @Get(':id')
  findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.workflowsService.findOne(requireTeamId(user), id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    return this.workflowsService.update(requireTeamId(user), id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN')
  async remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.workflowsService.remove(requireTeamId(user), id);
  }

  @Get(':id/versions')
  listVersions(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.workflowsService.listVersions(requireTeamId(user), id);
  }

  @Post(':id/versions/:versionId/restore')
  restoreVersion(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    return this.workflowsService.restoreVersion(
      requireTeamId(user),
      id,
      versionId,
    );
  }
}

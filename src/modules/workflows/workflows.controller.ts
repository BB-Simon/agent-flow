import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtPayload } from '../auth/auth.constants';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { WorkflowsService } from './workflows.service';

@Controller('workflows')
@UseGuards(JwtAuthGuard)
export class WorkflowsController {
  constructor(private readonly workflowsService: WorkflowsService) {}

  private requireTeamId(user: JwtPayload): string {
    if (!user.teamId) {
      throw new ForbiddenException('You do not belong to a team');
    }
    return user.teamId;
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateWorkflowDto) {
    return this.workflowsService.create(this.requireTeamId(user), dto);
  }

  @Get()
  findAll(@CurrentUser() user: JwtPayload) {
    return this.workflowsService.findAll(this.requireTeamId(user));
  }

  @Get(':id')
  findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.workflowsService.findOne(this.requireTeamId(user), id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    return this.workflowsService.update(this.requireTeamId(user), id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN')
  async remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.workflowsService.remove(this.requireTeamId(user), id);
  }

  @Get(':id/versions')
  listVersions(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.workflowsService.listVersions(this.requireTeamId(user), id);
  }

  @Post(':id/versions/:versionId/restore')
  restoreVersion(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    return this.workflowsService.restoreVersion(
      this.requireTeamId(user),
      id,
      versionId,
    );
  }
}

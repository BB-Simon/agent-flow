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
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { requireTeamId } from '../../common/utils/team.util';
import { JwtPayload } from '../auth/auth.constants';
import { AcceptInviteDto } from './dto/accept-invite.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { TeamService } from './team.service';

@Controller('team')
@UseGuards(JwtAuthGuard)
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get('members')
  listMembers(@CurrentUser() user: JwtPayload) {
    return this.teamService.listMembers(requireTeamId(user));
  }

  @Post('invites')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN')
  async inviteMember(
    @CurrentUser() user: JwtPayload,
    @Body() dto: InviteMemberDto,
  ) {
    await this.teamService.inviteMember(requireTeamId(user), user.sub, dto);
    return { success: true };
  }

  @Post('invites/accept')
  @HttpCode(HttpStatus.OK)
  async acceptInvite(
    @CurrentUser() user: JwtPayload,
    @Body() dto: AcceptInviteDto,
  ) {
    await this.teamService.acceptInvite(user.sub, user.email, dto.token);
    return { success: true };
  }

  @Patch('members/:userId/role')
  @UseGuards(RolesGuard)
  @Roles('OWNER')
  changeRole(
    @CurrentUser() user: JwtPayload,
    @Param('userId') userId: string,
    @Body() dto: ChangeRoleDto,
  ) {
    return this.teamService.changeMemberRole(
      requireTeamId(user),
      userId,
      dto.role,
    );
  }

  @Delete('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(RolesGuard)
  @Roles('OWNER')
  async removeMember(
    @CurrentUser() user: JwtPayload,
    @Param('userId') userId: string,
  ) {
    await this.teamService.removeMember(requireTeamId(user), userId, user.sub);
  }
}

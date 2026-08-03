import {
  Body,
  Controller,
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
import { AcceptInviteDto } from './dto/accept-invite.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { TeamService } from './team.service';

@Controller('team')
@UseGuards(JwtAuthGuard)
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  private requireTeamId(user: JwtPayload): string {
    if (!user.teamId) {
      throw new ForbiddenException('You do not belong to a team');
    }
    return user.teamId;
  }

  @Get('members')
  listMembers(@CurrentUser() user: JwtPayload) {
    return this.teamService.listMembers(this.requireTeamId(user));
  }

  @Post('invites')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN')
  async inviteMember(
    @CurrentUser() user: JwtPayload,
    @Body() dto: InviteMemberDto,
  ) {
    await this.teamService.inviteMember(
      this.requireTeamId(user),
      user.sub,
      dto,
    );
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
      this.requireTeamId(user),
      userId,
      dto.role,
    );
  }
}

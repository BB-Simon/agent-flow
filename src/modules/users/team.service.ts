import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '../../../generated/prisma/enums';
import { generateRawToken, hashToken } from '../../common/utils/token.util';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { InviteMemberDto } from './dto/invite-member.dto';

const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async listMembers(teamId: string) {
    return this.prisma.user.findMany({
      where: { teamId },
      select: {
        id: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async inviteMember(
    teamId: string,
    invitedById: string,
    dto: InviteMemberDto,
  ) {
    const existingMember = await this.prisma.user.findFirst({
      where: { teamId, email: dto.email },
    });
    if (existingMember) {
      throw new BadRequestException(
        'This user is already a member of the team',
      );
    }

    const team = await this.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
    });

    const rawToken = generateRawToken();
    await this.prisma.teamInvite.create({
      data: {
        teamId,
        email: dto.email,
        role: dto.role ?? Role.MEMBER,
        tokenHash: hashToken(rawToken),
        invitedById,
        expiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_MS),
      },
    });

    await this.mail.sendTeamInviteEmail(dto.email, team.name, rawToken);
  }

  async acceptInvite(userId: string, userEmail: string, rawToken: string) {
    const invite = await this.prisma.teamInvite.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });

    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired invite');
    }
    if (invite.email.toLowerCase() !== userEmail.toLowerCase()) {
      throw new ForbiddenException(
        'This invite was issued for a different email address',
      );
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { teamId: invite.teamId, role: invite.role },
      }),
      this.prisma.teamInvite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      }),
    ]);
  }

  async changeMemberRole(teamId: string, targetUserId: string, newRole: Role) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });
    if (!target || target.teamId !== teamId) {
      throw new NotFoundException('Team member not found');
    }

    if (target.role === Role.OWNER && newRole !== Role.OWNER) {
      const ownerCount = await this.prisma.user.count({
        where: { teamId, role: Role.OWNER },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException('A team must have at least one OWNER');
      }
    }

    return this.prisma.user.update({
      where: { id: targetUserId },
      data: { role: newRole },
      select: { id: true, email: true, role: true },
    });
  }

  /**
   * Removing a member never leaves them teamless — every account is expected
   * to have a team (same invariant signup relies on) — so they're spun back
   * out into their own fresh personal team, exactly like a new signup.
   */
  async removeMember(
    teamId: string,
    targetUserId: string,
    requestedByUserId: string,
  ) {
    if (targetUserId === requestedByUserId) {
      throw new BadRequestException('You cannot remove yourself from the team');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });
    if (!target || target.teamId !== teamId) {
      throw new NotFoundException('Team member not found');
    }

    if (target.role === Role.OWNER) {
      const ownerCount = await this.prisma.user.count({
        where: { teamId, role: Role.OWNER },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException('A team must have at least one OWNER');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const personalTeam = await tx.team.create({
        data: { name: `${target.email.split('@')[0]}'s Team` },
      });
      await tx.user.update({
        where: { id: targetUserId },
        data: { teamId: personalTeam.id, role: Role.OWNER },
      });
    });
  }
}

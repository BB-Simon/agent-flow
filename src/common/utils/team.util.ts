import { ForbiddenException } from '@nestjs/common';
import { JwtPayload } from '../../modules/auth/auth.constants';

export function requireTeamId(user: JwtPayload): string {
  if (!user.teamId) {
    throw new ForbiddenException('You do not belong to a team');
  }
  return user.teamId;
}

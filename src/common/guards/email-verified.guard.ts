import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../../modules/auth/auth.constants';

/**
 * Gate for actions that require a verified email. Must run after JwtAuthGuard
 * (relies on `request.user` being populated).
 */
@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: JwtPayload }>();
    if (!request.user?.emailVerified) {
      throw new ForbiddenException('Email verification required');
    }
    return true;
  }
}

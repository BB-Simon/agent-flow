import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { JwtPayload } from '../../modules/auth/auth.constants';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * Restricts a route to specific team roles. Must run after JwtAuthGuard
 * (relies on `request.user` being populated) and is a no-op if no
 * `@Roles(...)` metadata is present on the route.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user: JwtPayload }>();
    if (!requiredRoles.includes(request.user?.role)) {
      throw new ForbiddenException('Insufficient role for this action');
    }
    return true;
  }
}

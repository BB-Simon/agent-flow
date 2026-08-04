import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import Redis from 'ioredis';
import { API_KEY_SCOPE_KEY } from '../decorators/api-key-scope.decorator';
import { PLAN_LIMITS } from '../../modules/billing/plan-limits';
import { PrismaService } from '../../prisma/prisma.service';
import { hashToken } from '../utils/token.util';

const RATE_LIMIT_WINDOW_SECONDS = 60;

export interface ApiKeyContext {
  teamId: string;
  apiKeyId: string;
  scopes: string[];
}

/**
 * Authenticates public API requests via the `x-api-key` header (in place of
 * the cookie-based JwtAuthGuard), enforces the key's scopes, and rate-limits
 * per key using a Redis counter sized by the owning team's plan.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly redis: Redis;

  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
  ) {
    this.redis = new Redis({
      host: this.config.get<string>('REDIS_HOST') ?? 'localhost',
      port: this.config.get<number>('REDIS_PORT') ?? 6389,
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const rawKey = request.headers['x-api-key'];
    if (!rawKey || typeof rawKey !== 'string') {
      throw new UnauthorizedException('Missing x-api-key header');
    }

    const apiKey = await this.prisma.apiKey.findUnique({
      where: { keyHash: hashToken(rawKey) },
    });
    if (!apiKey || apiKey.revokedAt) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    const requiredScope = this.reflector.getAllAndOverride<string | undefined>(
      API_KEY_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredScope && !apiKey.scopes.includes(requiredScope)) {
      throw new ForbiddenException(
        `This API key does not have the "${requiredScope}" scope`,
      );
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { teamId: apiKey.teamId },
    });
    const plan = subscription?.plan ?? 'FREE';
    await this.enforceRateLimit(
      apiKey.id,
      PLAN_LIMITS[plan].maxApiRequestsPerMinute,
    );

    void this.prisma.apiKey
      .update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {});

    (request as Request & { apiKeyContext: ApiKeyContext }).apiKeyContext = {
      teamId: apiKey.teamId,
      apiKeyId: apiKey.id,
      scopes: apiKey.scopes,
    };

    return true;
  }

  private async enforceRateLimit(
    apiKeyId: string,
    limit: number,
  ): Promise<void> {
    const bucket = Math.floor(Date.now() / 1000 / RATE_LIMIT_WINDOW_SECONDS);
    const key = `apikey-rl:${apiKeyId}:${bucket}`;

    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);
    }

    if (count > limit) {
      throw new HttpException(
        'API rate limit exceeded for your plan',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

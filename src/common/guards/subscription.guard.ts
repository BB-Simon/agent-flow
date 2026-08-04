import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import {
  PLAN_LIMIT_KEY,
  PlanLimitResource,
} from '../decorators/plan-limit.decorator';
import { JwtPayload } from '../../modules/auth/auth.constants';
import { PLAN_LIMITS } from '../../modules/billing/plan-limits';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyContext } from './api-key.guard';
import { currentBillingPeriod } from '../utils/billing-period.util';
import { requireTeamId } from '../utils/team.util';

const DEFAULT_GRACE_PERIOD_DAYS = 7;

/**
 * Gates a route by the team's plan: blocks past_due teams once their grace
 * period has elapsed, and blocks the specific resource (`@PlanLimit(...)`)
 * once the team has hit that plan's cap. Must run after JwtAuthGuard (or
 * after ApiKeyGuard, for the public API — either populates the team
 * context this guard reads).
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const resource = this.reflector.getAllAndOverride<
      PlanLimitResource | undefined
    >(PLAN_LIMIT_KEY, [context.getHandler(), context.getClass()]);
    if (!resource) return true;

    const request = context
      .switchToHttp()
      .getRequest<
        Request & { user?: JwtPayload; apiKeyContext?: ApiKeyContext }
      >();
    const teamId = request.user
      ? requireTeamId(request.user)
      : request.apiKeyContext?.teamId;
    if (!teamId) {
      throw new ForbiddenException('No team context for this request');
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { teamId },
    });
    const plan = subscription?.plan ?? 'FREE';
    const status = subscription?.status ?? 'active';

    this.assertGoodStanding(status, subscription?.pastDueSince ?? null);

    const limits = PLAN_LIMITS[plan];

    if (resource === 'workflows') {
      const count = await this.prisma.workflow.count({ where: { teamId } });
      if (count >= limits.maxWorkflows) {
        throw new ForbiddenException(
          `Your ${plan} plan allows up to ${limits.maxWorkflows} workflow(s). Upgrade to create more.`,
        );
      }
    }

    if (resource === 'runsPerMonth') {
      const { periodStart } = currentBillingPeriod();

      const count = await this.prisma.run.count({
        where: { workflow: { teamId }, startedAt: { gte: periodStart } },
      });
      if (count >= limits.maxRunsPerMonth) {
        throw new ForbiddenException(
          `Your ${plan} plan allows up to ${limits.maxRunsPerMonth} runs per month. Upgrade for higher limits.`,
        );
      }
    }

    return true;
  }

  private assertGoodStanding(status: string, pastDueSince: Date | null) {
    if (status === 'active' || status === 'trialing') return;

    if (status === 'past_due') {
      const graceDays =
        this.config.get<number>('BILLING_GRACE_PERIOD_DAYS') ??
        DEFAULT_GRACE_PERIOD_DAYS;
      const graceMs = graceDays * 24 * 60 * 60 * 1000;
      const withinGrace = pastDueSince
        ? Date.now() - pastDueSince.getTime() < graceMs
        : true;
      if (withinGrace) return;

      throw new ForbiddenException(
        'Your subscription payment is past due. Please update your billing details to continue.',
      );
    }

    throw new ForbiddenException(
      "Your team's subscription is not active. Please update your billing details.",
    );
  }
}

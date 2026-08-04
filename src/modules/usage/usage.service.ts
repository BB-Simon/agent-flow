import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { currentBillingPeriod } from '../../common/utils/billing-period.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAN_LIMITS } from '../billing/plan-limits';

function finiteOrNull(n: number): number | null {
  return Number.isFinite(n) ? n : null;
}

@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Live current-period usage for one team, for the dashboard endpoint. */
  async getCurrentUsage(teamId: string) {
    const { periodStart, periodEnd } = currentBillingPeriod();
    const subscription = await this.prisma.subscription.findUnique({
      where: { teamId },
    });
    const plan = subscription?.plan ?? 'FREE';
    const limits = PLAN_LIMITS[plan];

    const [tokensUsed, runsUsed, workflowsUsed] = await Promise.all([
      this.sumTokens(teamId, periodStart, periodEnd),
      this.prisma.run.count({
        where: {
          workflow: { teamId },
          startedAt: { gte: periodStart, lt: periodEnd },
        },
      }),
      this.prisma.workflow.count({ where: { teamId } }),
    ]);

    return {
      plan,
      periodStart,
      periodEnd,
      tokensUsed,
      runsUsed,
      runsLimit: finiteOrNull(limits.maxRunsPerMonth),
      workflowsUsed,
      workflowsLimit: finiteOrNull(limits.maxWorkflows),
    };
  }

  /**
   * Rolls the current period's usage into UsageRecord for every team, once
   * a day. This is the historical/billing-reference rollup — the dashboard
   * endpoint above reads live numbers instead so it's never a day stale.
   */
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async aggregateAllTeams(): Promise<void> {
    const { periodStart, periodEnd } = currentBillingPeriod();
    const teams = await this.prisma.team.findMany({ select: { id: true } });

    for (const team of teams) {
      const [tokensUsed, runsCount] = await Promise.all([
        this.sumTokens(team.id, periodStart, periodEnd),
        this.prisma.run.count({
          where: {
            workflow: { teamId: team.id },
            startedAt: { gte: periodStart, lt: periodEnd },
          },
        }),
      ]);

      await this.prisma.usageRecord.upsert({
        where: { teamId_periodStart: { teamId: team.id, periodStart } },
        create: {
          teamId: team.id,
          tokensUsed,
          runsCount,
          periodStart,
          periodEnd,
        },
        update: { tokensUsed, runsCount },
      });
    }

    this.logger.log(
      `Aggregated usage for ${teams.length} team(s) for period starting ${periodStart.toISOString()}`,
    );
  }

  private async sumTokens(
    teamId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<number> {
    const result = await this.prisma.tokenUsageLog.aggregate({
      where: { teamId, createdAt: { gte: periodStart, lt: periodEnd } },
      _sum: { totalTokens: true },
    });
    return result._sum.totalTokens ?? 0;
  }
}

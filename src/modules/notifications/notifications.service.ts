import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../../generated/prisma/client';
import { MailService } from '../auth/mail.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { NOTIFICATION_TYPES, NotificationType } from './notification-types';

const DEFAULT_REPEATED_FAILURE_THRESHOLD = 3;

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  async list(userId: string, query: ListNotificationsQueryDto) {
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const where = { userId, ...(query.unreadOnly ? { readAt: null } : {}) };

    const [notifications, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);

    return { notifications, total, unreadCount, limit, offset };
  }

  async markRead(userId: string, id: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, userId },
    });
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }
    if (notification.readAt) return;

    await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async notifyRunCompleted(
    runId: string,
    teamId: string,
    workflowName: string,
  ) {
    const userIds = await this.teamMemberIds(teamId);
    await this.createForUsers(
      userIds,
      NOTIFICATION_TYPES.RUN_COMPLETED,
      'Run completed',
      `"${workflowName}" finished running.`,
      { runId },
    );
  }

  async notifyRunFailed(
    runId: string,
    workflowId: string,
    teamId: string,
    workflowName: string,
  ) {
    const userIds = await this.teamMemberIds(teamId);
    await this.createForUsers(
      userIds,
      NOTIFICATION_TYPES.RUN_FAILED,
      'Run failed',
      `"${workflowName}" failed to complete.`,
      { runId },
    );

    await this.maybeNotifyRepeatedFailures(workflowId, teamId, workflowName);
  }

  async notifyHumanReviewNeeded(
    runId: string,
    teamId: string,
    workflowName: string,
    nodeId: string,
  ) {
    const userIds = await this.teamMemberIds(teamId);
    await this.createForUsers(
      userIds,
      NOTIFICATION_TYPES.HUMAN_REVIEW_NEEDED,
      'Human review needed',
      `"${workflowName}" is waiting for your review.`,
      { runId, nodeId },
    );
  }

  async notifyPaymentFailed(teamId: string, teamName: string) {
    const admins = await this.prisma.user.findMany({
      where: { teamId, role: { in: ['OWNER', 'ADMIN'] } },
      select: { id: true, email: true },
    });
    if (admins.length === 0) return;

    await this.createForUsers(
      admins.map((u) => u.id),
      NOTIFICATION_TYPES.PAYMENT_FAILED,
      'Payment failed',
      `A payment for "${teamName}" failed. Please update your billing details.`,
      { teamId },
    );

    await Promise.all(
      admins.map((admin) =>
        this.mail.sendPaymentFailedEmail(admin.email, teamName),
      ),
    );
  }

  private async maybeNotifyRepeatedFailures(
    workflowId: string,
    teamId: string,
    workflowName: string,
  ) {
    const threshold =
      this.config.get<number>('REPEATED_FAILURE_THRESHOLD') ??
      DEFAULT_REPEATED_FAILURE_THRESHOLD;

    const recentRuns = await this.prisma.run.findMany({
      where: { workflowId },
      orderBy: { startedAt: 'desc' },
      take: threshold + 1,
      select: { status: true },
    });

    const streak = recentRuns.slice(0, threshold);
    const priorRun = recentRuns[threshold];
    const justCrossedThreshold =
      streak.length === threshold &&
      streak.every((r) => r.status === 'failed') &&
      priorRun?.status !== 'failed';

    if (!justCrossedThreshold) return;

    const admins = await this.prisma.user.findMany({
      where: { teamId, role: { in: ['OWNER', 'ADMIN'] } },
      select: { email: true },
    });
    await Promise.all(
      admins.map((admin) =>
        this.mail.sendRepeatedFailureEmail(
          admin.email,
          workflowName,
          threshold,
        ),
      ),
    );
  }

  private async teamMemberIds(teamId: string): Promise<string[]> {
    const members = await this.prisma.user.findMany({
      where: { teamId },
      select: { id: true },
    });
    return members.map((m) => m.id);
  }

  private async createForUsers(
    userIds: string[],
    type: NotificationType,
    title: string,
    message: string,
    metadata?: Record<string, unknown>,
  ) {
    if (userIds.length === 0) return;

    await this.prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type,
        title,
        message,
        metadata: metadata as Prisma.InputJsonValue,
      })),
    });
  }
}

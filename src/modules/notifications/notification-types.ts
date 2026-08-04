export const NOTIFICATION_TYPES = {
  RUN_COMPLETED: 'run.completed',
  RUN_FAILED: 'run.failed',
  HUMAN_REVIEW_NEEDED: 'human_review.needed',
  PAYMENT_FAILED: 'payment.failed',
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

/**
 * Every team's usage period is the current UTC calendar month. This is a
 * deliberate simplification: it doesn't track each team's actual Stripe
 * billing cycle (FREE teams have none anyway), but it keeps the live
 * SubscriptionGuard checks and the usage dashboard/rollup reading the same
 * window, which matters more than cycle-exactness for an MVP.
 */
export function currentBillingPeriod(): { periodStart: Date; periodEnd: Date } {
  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { periodStart, periodEnd };
}

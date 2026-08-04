import { Plan } from '../../../generated/prisma/enums';

export interface PlanLimits {
  maxWorkflows: number;
  maxRunsPerMonth: number;
  /** Requests per minute allowed per API key, keyed by the owning team's plan. */
  maxApiRequestsPerMinute: number;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  FREE: { maxWorkflows: 1, maxRunsPerMonth: 20, maxApiRequestsPerMinute: 10 },
  PRO: {
    maxWorkflows: Infinity,
    maxRunsPerMonth: 500,
    maxApiRequestsPerMinute: 60,
  },
  TEAM: {
    maxWorkflows: Infinity,
    maxRunsPerMonth: Infinity,
    maxApiRequestsPerMinute: 300,
  },
};

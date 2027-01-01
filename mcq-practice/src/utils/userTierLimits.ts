export type UserPlan = 'free' | 'free_pass' | 'paid';

export const FREE_PASS_MONTHS = 3;
export const PRO_PLAN_PRICE = 199;

/**
 * Returns true when the user has unlimited access (either active 3-month Free Pass or ₹199 Pro Plan).
 */
export function hasUnlimitedAccess(plan?: UserPlan | string | null): boolean {
  return plan === 'paid' || plan === 'free_pass';
}

/**
 * Returns remaining whole days for a Free Pass / Pro Plan expiry ISO string.
 */
export function getRemainingAccessDays(expiresAt?: string | null): number | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime();
  if (Number.isNaN(ms)) return null;
  const diffMs = ms - Date.now();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function canTakeMockTest(plan: UserPlan): boolean {
  return hasUnlimitedAccess(plan);
}

export function getRemainingMockTests(plan: UserPlan): number {
  return hasUnlimitedAccess(plan) ? Infinity : 0;
}

export function canSolveMcq(plan: UserPlan): boolean {
  return hasUnlimitedAccess(plan);
}

export function getRemainingMcqs(plan: UserPlan): number {
  return hasUnlimitedAccess(plan) ? Infinity : 0;
}

export function canAskAiQuestion(plan: UserPlan): boolean {
  return hasUnlimitedAccess(plan);
}

export function getRemainingAiQuestions(plan: UserPlan): number {
  return hasUnlimitedAccess(plan) ? Infinity : 0;
}

export function isTopicUnlocked(_topicIndexInSubject: number, plan: UserPlan): boolean {
  return hasUnlimitedAccess(plan);
}

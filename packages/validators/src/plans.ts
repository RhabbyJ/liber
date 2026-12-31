// What sellers can buy. Plain data, no zod: the browser loads this file.

/**
 * A plan is paid every month until it is cancelled. It buys room and nothing else: never a badge, a place in the order of
 * buyers, or more about a buyer than others see. The numbers and prices are the owner's decision. Whoever has a plan already
 * keeps the price they agreed to when it changes here.
 */
export const PLANS = {
  FREE: { homes: 1, invites: 3, name: "Free", price: 0 },
  PLUS: { homes: 3, invites: 20, name: "Plus", price: 19 },
  PRO: { homes: 10, invites: 60, name: "Pro", price: 39 },
} as const;
export type Plan = keyof typeof PLANS;
export type PaidPlan = Exclude<Plan, "FREE">;
export const PAID_PLANS = ["PLUS", "PRO"] as const satisfies readonly PaidPlan[];

/** The invites of a plan are counted over this many days. */
export const PLAN_DAYS = 30;

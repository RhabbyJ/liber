import type { Job } from "../jobs/job";
import { endTestBadges, remindPaid, settleOpen } from "./check";
import { forgetOldIds } from "./forget";

export const jobs: Job[] = [
  { every: 30, name: "ID checks", run: async ({ deadline }) => ({ badgesEnded: await endTestBadges(), settled: await settleOpen(deadline), reminded: await remindPaid(deadline) }) },
  { every: 24 * 60, name: "Delete old IDs at Stripe", run: async ({ deadline }) => ({ deleted: await forgetOldIds(deadline) }) },
];

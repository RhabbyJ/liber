import type { Job } from "../jobs/job";
import { endTestBadges, remindPaid, settleOpen } from "./check";

export const jobs: Job[] = [
  { every: 30, name: "ID checks", run: async ({ deadline }) => ({ badgesEnded: await endTestBadges(), settled: await settleOpen(deadline), reminded: await remindPaid(deadline) }) },
];

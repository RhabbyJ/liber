import type { Job } from "../jobs/job";
import { endTestBadges, settleOpen } from "./check";

export const jobs: Job[] = [
  { every: 30, name: "ID checks", run: async ({ deadline }) => ({ badgesEnded: await endTestBadges(), settled: await settleOpen(deadline) }) },
];

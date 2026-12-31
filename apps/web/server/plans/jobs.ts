import type { Job } from "../jobs/job";
import { settleDue } from "./plans";

export const jobs: Job[] = [{ every: 30, name: "Plans", run: async ({ deadline }) => ({ settled: await settleDue(deadline) }) }];

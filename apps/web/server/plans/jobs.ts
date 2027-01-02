import type { Job } from "../jobs/job";
import { remindYearly, settleDue } from "./plans";

export const jobs: Job[] = [{ every: 30, name: "Plans", run: async ({ deadline }) => ({ reminded: await remindYearly(), settled: await settleDue(deadline) }) }];

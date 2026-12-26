import { clearOld } from "../jobs/clear";
import type { Job } from "../jobs/job";
import { tellAdmins } from "./daily";
import { sendMail } from "./outbox";
import { jobs as savedBuyers } from "./saved-buyers";

/** Sending mail, news about saved buyers, the admins' morning mail, and clearing old rows. */
export const jobs: Job[] = [
  { every: 1, name: "Send emails", run: ({ deadline }) => sendMail(deadline), seconds: 40 },
  { every: 15, name: "Tell admins what waits", run: async ({ now }) => ({ told: await tellAdmins(now) }) },
  { every: 60, name: "Clear old records", run: ({ deadline }) => clearOld(deadline) },
  ...savedBuyers,
];

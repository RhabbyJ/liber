import { countOf } from "../../lib/format";
import type { Job } from "../jobs/job";
import { givenUp, updateSignIns } from "./sign-in";

export const SIGN_IN_JOB = "Update logins";

/** Tells the login service about suspended and restored accounts. What it refused for hours stands on the health page as a failure. */
export const jobs: Job[] = [
  {
    every: 1,
    name: SIGN_IN_JOB,
    run: async ({ deadline }) => {
      const done = await updateSignIns({ deadline });
      const stuck = await givenUp();
      if (stuck) throw new Error(`The login service refused ${countOf(stuck, "account")} for hours. The desk names ${stuck === 1 ? "it" : "them"}.`);
      return done;
    },
  },
];

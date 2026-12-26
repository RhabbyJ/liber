import type { NextRequest } from "next/server";
import { errorResponse, privateJson } from "../../../../server/core/route";
import { isTheClock } from "../../../../server/jobs/clock";
import { runDueJobs } from "../../../../server/jobs/runner";

/** Vercel ends the request then. The runner stops by itself before. */
export const maxDuration = 60;

/** Called once a minute: by Vercel (vercel.json), and on a developer's computer by scripts/local/stack.mjs. */
export async function GET(request: NextRequest) {
  if (!isTheClock(request.headers.get("authorization"))) return privateJson({ code: "FORBIDDEN", error: "Only the clock may do this." }, 401);
  try {
    const jobs = await runDueJobs();
    // Vercel counts a call as failed when it does not answer 200.
    return privateJson({ jobs }, jobs.every(({ ok }) => ok) ? 200 : 500);
  } catch (error) {
    return errorResponse("GET /api/maintenance/run", error);
  }
}

export const POST = GET;

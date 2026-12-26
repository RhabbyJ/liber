import { summarizeError } from "../error-summary";

/** A fault worth knowing about: one safe line in the log, and Sentry when it is set up. `where` is a fixed label. */
export async function reportError(where: string, error: unknown) {
  console.error(where, summarizeError(error));
  if (!process.env.SENTRY_DSN?.trim()) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error, { tags: { where } });
  } catch {
    // Reporting must never be the reason a request fails.
  }
}

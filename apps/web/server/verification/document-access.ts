import { AppError } from "../core/errors";
import { testingMode } from "../testing-mode";

/**
 * Private documents cannot be checked for malware yet, so on a public site they can be neither sent, reviewed nor
 * opened. They can while only the team tests, and on a developer's computer. This gate goes when every stored file is
 * scanned before anybody sees it: docs/product/production-decisions.md.
 */
export function confidentialDocumentAccessEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return testingMode(env) || isOnThisComputer(env);
}

/** The development server, the tests and the built site at a local address. Vercel names itself in every deployment. */
function isOnThisComputer(env: Readonly<Record<string, string | undefined>>) {
  if (env.VERCEL || env.VERCEL_ENV) return false;
  if (env.NODE_ENV === "development" || env.NODE_ENV === "test") return true;
  return URL.canParse(env.SITE_URL ?? "") && ["127.0.0.1", "localhost"].includes(new URL(env.SITE_URL!).hostname);
}

export function requireConfidentialDocumentAccess() {
  if (!confidentialDocumentAccessEnabled()) {
    throw new AppError("UNAVAILABLE", "Private documents aren't available right now. Try again later.");
  }
}

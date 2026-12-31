/** Why something was refused. Screens decide on these, never on the English text. */
export type AppErrorCode =
  | "CONFLICT"
  | "FORBIDDEN"
  | "INVALID"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "SIGNED_OUT"
  | "UNAVAILABLE"
  | (string & {});

const STATUS: Record<string, number> = {
  CONFLICT: 409, FORBIDDEN: 403, INVALID: 400, NOT_FOUND: 404, RATE_LIMITED: 429, SIGNED_OUT: 401, UNAVAILABLE: 503,
};

type Options = { cause?: unknown; errors?: Record<string, string>; retryAfter?: number; status?: number };

/**
 * An expected refusal. `message` is shown to the person as it is, so it says what happened and what to do next.
 * Everything else that is thrown is a fault: it is reported, and the person sees a general sentence.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  /** All that Next.js tells a page about an error on the server. app/error.tsx knows an outage by it. */
  readonly digest?: string;
  /** One message per form field, by input name. */
  readonly errors?: Record<string, string>;
  /** Seconds until it is worth trying again. */
  readonly retryAfter?: number;
  readonly status: number;

  constructor(code: AppErrorCode, message: string, { cause, errors, retryAfter, status }: Options = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "AppError";
    this.code = code;
    if (code === "UNAVAILABLE") this.digest = "LIBER_UNAVAILABLE";
    this.errors = errors;
    this.retryAfter = retryAfter;
    this.status = status ?? STATUS[code] ?? 400;
  }
}

export const invalid = (message: string, errors?: Record<string, string>) => new AppError("INVALID", message, { errors });
export const conflict = (message: string) => new AppError("CONFLICT", message);
export const signedOut = () => new AppError("SIGNED_OUT", "You're logged out. Log in again.");
/** The same answer for "does not exist" and "not yours". */
export const notFound = (message = "This is no longer available.") => new AppError("NOT_FOUND", message);
export const unavailable = (cause?: unknown) => new AppError("UNAVAILABLE", "LiberDoor can't be reached right now. Try again in a minute.", { cause });

export function rateLimited(retryAfter: number) {
  return new AppError("RATE_LIMITED", `That's a lot in a short time. Try again in ${waitText(retryAfter)}.`, { retryAfter });
}

/** "20 seconds", "4 minutes", "2 hours": rounded up, so trying again then works. */
export function waitText(seconds: number) {
  const [amount, unit] = seconds < 60 ? [Math.max(1, Math.ceil(seconds)), "second"]
    : seconds < 3_600 ? [Math.ceil(seconds / 60), "minute"]
      : [Math.ceil(seconds / 3_600), "hour"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

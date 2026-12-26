import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { hasRole, type AppRole, type SessionUser } from "../authz";
import { getSessionUser } from "../session";
import { AppError, notFound, signedOut } from "./errors";
import { formObject, parseInput } from "./input";
import { limit, type Limit } from "./limit";
import { asOutage } from "./outage";
import { samePersonAsForm } from "./person";
import { reportError } from "./report";

type Done<T> = Omit<Extract<ActionResult<T>, { ok: true }>, "ok"> | undefined | void;

type Options<S extends z.ZodType> = {
  /** What the form must hold. */
  input: S;
  /** Counted per person. */
  limit?: Limit;
  /** A fixed label for the log, "invite.send". */
  name: string;
  /** Leave out when any signed-in person may do it. */
  role?: AppRole;
};

/**
 * A server action for <ActionForm>: signed in, the person the page was made for, allowed, within its limit, input checked, then `run`.
 * Whatever `run` does must still check that the thing it changes belongs to `user`.
 * A refusal (AppError) comes back as a value; a fault is reported and comes back as a general sentence.
 *
 *   export const withdrawInvite = action({ input: withdrawSchema, name: "invite.withdraw", role: "SELLER" },
 *     async ({ input, user }) => { …; return { message: "Invite withdrawn" }; });
 */
export function action<S extends z.ZodType, T = undefined>(
  options: Options<S>,
  run: (context: { input: z.output<S>; user: SessionUser }) => Promise<Done<T>>,
): FormAction<T> {
  return async (_previous, form) => {
    try {
      const user = await getSessionUser();
      if (!user) throw signedOut();
      samePersonAsForm(user.id, form);
      if (options.role && !hasRole(user, options.role)) throw notFound();
      if (options.limit) await limit(options.limit, user.id);
      const input = parseInput(options.input, formObject(form, options.input));
      return { ...(await run({ input, user })), ok: true };
    } catch (error) {
      unstable_rethrow(error);
      return refusal(options.name, error);
    }
  };
}

/** The answer to an error, for the few actions that cannot use `action()` (signing in, for example). */
export async function refusal(name: string, thrown: unknown): Promise<Extract<ActionResult<never>, { ok: false }>> {
  const error = asOutage(thrown);
  if (error instanceof AppError) {
    if (error.code === "UNAVAILABLE" && error.cause) await reportError(`Action ${name} could not reach something.`, error.cause);
    return { code: error.code, errors: error.errors, message: error.message, ok: false };
  }
  await reportError(`Action ${name} failed.`, error);
  return { code: "FAILED", message: "Something went wrong on our side. Nothing was changed. Try again.", ok: false };
}

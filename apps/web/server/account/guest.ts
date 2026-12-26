import { headers } from "next/headers";
import { redirect, RedirectType, unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { FormAction } from "../../lib/action-result";
import { isSignInPage } from "../auth-intent";
import { refusal } from "../core/action";
import { formObject, parseInput } from "../core/input";
import { clientIpFromHeaders } from "../rate-limit";

/**
 * A server action for somebody who is not signed in, like action() for everybody else: input checked, then `run`,
 * then on to the page it returns. Without a page they stay where they are. `address` is the visitor's network address.
 */
export function guestAction<S extends z.ZodType>(
  options: { input: S; name: string },
  run: (context: { address: string; input: z.output<S> }) => Promise<{ message?: string; page?: string | null } | string | null | void>,
): FormAction<never> {
  return async (_previous, form) => {
    let done;
    try {
      const input = parseInput(options.input, formObject(form, options.input));
      done = await run({ address: clientIpFromHeaders(await headers()), input });
    } catch (error) {
      unstable_rethrow(error);
      return refusal(options.name, error);
    }
    const { message, page } = typeof done === "string" ? { message: undefined, page: done } : done ?? {};
    // Once they are in, Back leads to where they came from and not to a form that is done.
    if (page) redirect(page, isSignInPage(page) ? RedirectType.push : RedirectType.replace);
    return { message, ok: true };
  };
}

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { currentPerson, PERSON_FIELD } from "../../lib/whose-tab";
import { joinAnswer } from "./sending";

export type Fields = Record<string, boolean | number | string | string[]>;

/**
 * Calls an action for something that is no form: a switch, a menu item, something that saves by itself. Start it with
 * `useSending` when a button should show that it is under way, or when the action can lead to another page.
 */
export function call<T>(action: FormAction<T>, fields: Fields | FormData = {}) {
  return answerOf(() => action(null, signed(fields instanceof FormData ? fields : formOf(fields))));
}

/** Everything that is sent says whom its page was made for, see lib/whose-tab.ts. */
export function signed(form: FormData) {
  form.set(PERSON_FIELD, currentPerson());
  return form;
}

function formOf(fields: Fields) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const one of [value].flat()) form.append(name, String(one));
  return form;
}

/**
 * What an action answered. An answer that never came is a refusal like any other, and whatever was typed is still there.
 * Offline it is not even tried: only then is it certain that nothing was sent.
 */
export async function answerOf<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  if (!navigator.onLine) return { ...unanswered("You're offline. Nothing was sent. Try again when you're connected."), offline: true };
  try {
    joinAnswer();
    return await run();
  } catch (error) {
    unstable_rethrow(error); // on to another page
    // Trying again is no use, so it has a code of its own.
    if (unstable_isUnrecognizedActionError(error)) return { code: "OUTDATED", message: "LiberDoor was just updated. Load this page again, then repeat this.", ok: false };
    return unanswered("LiberDoor didn't answer. Try again.");
  }
}

const unanswered = (message: string) => ({ code: "UNANSWERED", message, ok: false }) as const;

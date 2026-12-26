"use client";

import { useFreshPage } from "../../lib/fresh-page";

/**
 * Keeps a page about invites current while somebody looks at it. `until`: when the time to reply is up. `marksRead`: opening
 * the page is what marks it as read, so that is no news to it, and Back is not held up by reading the page again.
 */
export function LiveRefresh({ marksRead = false, ...page }: { asOf: string; marksRead?: boolean; until?: string }) {
  useFreshPage({ ...page, matters: ({ kind }) => !(marksRead && kind === "read") });
  return null;
}

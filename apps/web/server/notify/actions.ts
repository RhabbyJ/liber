"use server";

import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "../../lib/action-result";
import { countOf } from "../../lib/format";
import { audit } from "../audit";
import { action, refusal } from "../core/action";
import { inTransaction } from "../core/db";
import { conflict } from "../core/errors";
import { sendAgain } from "./outbox";
import { EMAIL_TOPICS, setEmailPreference } from "./preferences";
import { changeByLink } from "./unsubscribe";

const preferenceSchema = z.object({ on: z.enum(["true", "false"]), topic: z.enum(EMAIL_TOPICS) });

/** One switch in the account settings. */
export const saveEmailPreference = action({
  input: preferenceSchema, limit: { max: 120, name: "email-preference", per: 3_600 }, name: "notifications.preference",
}, async ({ input, user }) => {
  await setEmailPreference(user.id, input.topic, input.on === "true");
  return { message: "Saved" };
});

/** The one button of the page a mail leads to. It works without a login, see changeByLink. */
export async function saveLinkedPreference(_previous: ActionResult<undefined> | null, form: FormData): Promise<ActionResult<undefined>> {
  try {
    await changeByLink(form.get("t"), form.get("on") === "true");
    refresh();
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    return refusal("notifications.unsubscribe", error);
  }
}

/** "Try again" on the health page: one mail that was given up, or all of them. */
export const retryEmails = action({
  input: z.object({ id: z.string().min(1).max(64).optional() }), limit: { max: 60, name: "email-retry", per: 3_600 }, name: "notifications.retry", role: "ADMIN",
}, async ({ input: { id }, user }) => {
  const count = await inTransaction(async (tx) => {
    const emails = await sendAgain(tx, id);
    if (emails) await audit(tx, { action: "email.retried", actorId: user.id, details: { emails }, target: { id: id ?? "all", type: "Email" } });
    return emails;
  });
  refresh(); // also after a refusal: then the page shows what happened in the meantime
  if (!count) throw conflict("This was tried again already.");
  return { message: count === 1 ? "1 email is on its way again." : `${countOf(count, "email")} are on their way again.` };
});

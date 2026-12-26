"use server";

import { BADGES, buyerAbout, buyerAreas, buyerFeatures, buyerHome, buyerMoney, labelOf, rowId, type BuyerInput } from "@liber/validators";
import { refresh } from "next/cache";
import { z } from "zod";
import type { FormAction } from "../../lib/action-result";
import type { ProfilePart } from "../../lib/buyer-profile";
import { money } from "../../lib/format";
import { action } from "../core/action";
import { pauseProfile, publishProfile, saveProfile } from "./change";
import { withdrawDocument } from "./documents";
import { giveTestPreApproval } from "./test-badge";

// While somebody fills in the first profile every pause saves, so this is far above what a person can do by hand.
const SAVES = { max: 900, name: "buyer-save", per: 3600 };
const SWITCHES = { max: 40, name: "buyer-switch", per: 3600 };

export const saveAreas = saving("areas", buyerAreas);
export const saveHome = saving("home", buyerHome);
export const saveFeatures = saving("features", buyerFeatures);
export const saveMoney = saving("money", buyerMoney);
export const saveAbout = saving("about", buyerAbout);

/** Saves one part. The form can hold the same part as the page had it from the server, as text in `before`. */
function saving(part: ProfilePart, answers: z.ZodType<Partial<BuyerInput>>): FormAction<undefined> {
  return async (previous, form) => action({ input: answers, limit: SAVES, name: `buyer.${part}`, role: "BUYER" }, async ({ input, user }) => {
    // While the first profile is filled in, the browser has the newest answers, and the address changes with every question.
    // A refresh in between can end in loading the whole page again.
    const { lost, wasOnline } = await saveProfile(user.id, part, input, answers.safeParse(objectIn(form.get("before"))).data ?? null);
    if (wasOnline) refresh();
    return { message: lost ? `Saved. Your badge “${labelOf(BADGES, lost.badge)}” covers homes up to ${money(lost.covers)}, so sellers don't see it now.` : "Saved" };
  })(previous, form);
}

function objectIn(text: FormDataEntryValue | null): unknown {
  try {
    return typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** For the first time and after a pause. The first time ends on a page of its own. */
export const publish = action({ input: z.object({}), limit: SWITCHES, name: "buyer.publish", role: "BUYER" }, async ({ user }) => {
  const { first, hidden } = await publishProfile(user.id);
  const message = hidden ? "Saved" : "Sellers can find you now";
  if (first && !hidden) return { message, next: "/buyer/profile?published=1" };
  refresh();
  return { message };
});

export const pause = action({ input: z.object({}), limit: SWITCHES, name: "buyer.pause", role: "BUYER" }, async ({ user }) => {
  refresh(); // Also when it is refused: then the page shows something that is over.
  await pauseProfile(user.id);
  return { message: "Paused" };
});

/** `reviewed`: whether the page the person pressed on showed it as approved. */
export const withdraw = action(
  { input: z.object({ documentId: rowId, reviewed: z.enum(["no", "yes"]) }), limit: { max: 40, name: "buyer-withdraw", per: 3600 }, name: "buyer.withdraw", role: "BUYER" },
  async ({ input, user }) => {
    refresh();
    await withdrawDocument(user.id, input.documentId, input.reviewed === "yes");
    return { message: "Withdrawn" };
  },
);

export const giveMyselfTestBadge = action({ input: z.object({}), limit: { max: 20, name: "buyer-test-badge", per: 3600 }, name: "buyer.test-badge", role: "BUYER" }, async ({ user }) => {
  await giveTestPreApproval(user.id);
  refresh();
  return { message: "Test badge added for 24 hours." };
});

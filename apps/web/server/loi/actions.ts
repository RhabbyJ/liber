"use server";

import { answerLoiSchema, loiOutcomeSchema, loiSellerSchema, ownCostsSchema, sendLoiSchema, startLoiSchema, uuid } from "@liber/validators";
import { refresh } from "next/cache";
import { z } from "zod";
import { endTime } from "../../lib/format";
import { firstName } from "../../lib/person";
import { action } from "../core/action";
import { endLetter } from "./answer";
import { discardDraft } from "./draft";
import { sayOutcome } from "./outcome";
import { saveOwnCosts } from "./own-costs";
import { saveSeller } from "./seller";
import { sendLetter } from "./send";
import { startLetter } from "./start";

// Every one of them refreshes the page first, so also after a refusal: then it shows what happened in the meantime.
const answers = { max: 40, name: "loi-answer", per: 3600 };
const submits = { max: 40, name: "loi-send", per: 3600 };
const submitted = ({ to, until }: Awaited<ReturnType<typeof sendLetter>>) => ({ message: `Submitted. ${firstName({ name: to })} can reply until ${endTime(until)}.` });

/** Opens the letter of a conversation, and begins it when there is none. Field: conversationId. */
export const startLoi = action({ input: startLoiSchema, limit: { max: 60, name: "loi-start", per: 3600 }, name: "loi.start" }, async ({ input, user }) => {
  return { next: `/negotiations/${await startLetter(user.id, input.conversationId)}` };
});

/** Fields: letterId, sequence, version (of the saved draft), actionId. Codes: DRAFT_GONE, PRE_APPROVAL_MISSING. */
export const sendLoi = action({ input: sendLoiSchema, limit: submits, name: "loi.send" }, async ({ input, user }) => {
  refresh();
  return submitted(await sendLetter(user.id, input));
});

/** The terms nobody answered in time, once more. Fields: letterId, sequence, actionId. Code: PRE_APPROVAL_MISSING. */
export const sendLoiAgain = action({ input: answerLoiSchema, limit: submits, name: "loi.again" }, async ({ input, user }) => {
  refresh();
  return submitted(await sendLetter(user.id, { ...input, version: null }));
});

/** Fields: letterId, sequence, actionId. Code: PRE_APPROVAL_MISSING. */
export const agreeLoi = action({ input: answerLoiSchema, limit: answers, name: "loi.agree" }, async ({ input, user }) => {
  refresh();
  await endLetter(user.id, "agree", input);
});

/** Fields: letterId, sequence, actionId. */
export const declineLoi = action({ input: answerLoiSchema, limit: answers, name: "loi.decline" }, async ({ input, user }) => {
  refresh();
  const { who } = await endLetter(user.id, "decline", input);
  return { message: `Declined. ${firstName({ name: who })} will be told.` };
});

/** Fields: letterId, sequence, actionId. */
export const withdrawLoi = action({ input: answerLoiSchema, limit: answers, name: "loi.withdraw" }, async ({ input, user }) => {
  refresh();
  const { who } = await endLetter(user.id, "withdraw", input);
  return { message: `Withdrawn. ${firstName({ name: who })} will be told.` };
});

/** Who sells, for whoever prepares the agreement, once both have agreed. Fields: letterId, name, email, phone, all three empty to take it back. */
export const nameSeller = action({ input: loiSellerSchema, limit: answers, name: "loi.seller" }, async ({ input: { letterId, ...seller }, user }) => {
  refresh();
  const { who } = await saveSeller(user.id, letterId, seller.name ? seller : null);
  return { message: seller.name ? `Saved. ${firstName({ name: who })} can see it.` : "Removed" };
});

/** What became of the terms both agreed on. Fields: letterId, say, was (how it stood on the page). */
export const sayLoiOutcome = action({ input: loiOutcomeSchema, limit: answers, name: "loi.outcome" }, async ({ input, user }) => {
  refresh();
  const { isAway, who } = await sayOutcome(user, input);
  return { message: isAway ? "Congratulations. The home is in your archive as sold." : `Saved. ${firstName({ name: who })} will be told.` };
});

/** What this person expects to pay besides, for the home of this letter and their eyes only. Fields: letterId, agentBps or agentCents, otherCents. */
export const noteCosts = action({ input: ownCostsSchema, limit: { max: 200, name: "loi-costs", per: 3600 }, name: "loi.costs" }, async ({ input, user }) => {
  const { agentBps, agentCents, letterId, otherCents } = input;
  await saveOwnCosts(user.id, letterId, { agent: agentBps !== null ? { bps: agentBps } : agentCents !== null ? { cents: agentCents } : null, other: otherCents });
  refresh();
});

/** Throws away what was written since the last version. Field: letterId. Data: every draft up to `gone` is thrown away. */
export const discardLoi = action({ input: z.object({ letterId: uuid }), limit: answers, name: "loi.discard" }, async ({ input, user }) => {
  const { gone, unsent } = await discardDraft(user.id, input.letterId);
  if (!unsent) refresh(); // from a first letter one goes back to the chat
  return { data: { gone }, message: unsent ? "Letter discarded" : "Changes discarded" };
});

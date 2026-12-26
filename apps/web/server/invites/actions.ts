"use server";

import { inviteInput, newInviteInput, seenInput } from "@liber/validators";
import { refresh } from "next/cache";
import { action } from "../core/action";
import { decline, markSeen, withdraw } from "./answer";
import { newInvite } from "./compose";
import { sayInterested } from "./interest";
import { remind } from "./remind";
import { sendInvite } from "./send";

/**
 * One seller, one buyer, one home. Fields: buyerProfileId, homeId, opening, note. Its refusals are in send.ts.
 * It does not refresh the page: with an overlay open that can load the whole site anew, see lib/fresh-page.ts.
 */
export const inviteBuyer = action({ input: newInviteInput, limit: { max: 60, name: "invite-send", per: 3600 }, name: "invite.send", role: "SELLER" }, async ({ input, user }) => {
  const { name, ...data } = await sendInvite(user.id, input);
  return { data, link: { href: `/messages/${data.conversationId}`, label: "Open chat" }, message: `Invite sent to ${name}` };
});

/** What the form starts with, once more: after a refusal something has changed. Field: buyerProfileId. */
export const readNewInvite = action({ input: newInviteInput.pick({ buyerProfileId: true }), limit: { max: 120, name: "invite-read", per: 3600 }, name: "invite.read", role: "SELLER" }, async ({ input, user }) => {
  const invite = await newInvite(user, input.buyerProfileId);
  return { data: invite && !("away" in invite) ? invite : null };
});

// The next four refresh the page first, so also after a refusal: then it shows what happened in the meantime.
const answers = { max: 60, name: "invite-answer", per: 3600 };

/** The buyer says no. Field: inviteId. */
export const declineInvite = action({ input: inviteInput, limit: answers, name: "invite.decline", role: "BUYER" }, async ({ input, user }) => {
  refresh();
  await decline(user.id, input.inviteId);
  return { message: "Invite declined" };
});

/** The buyer would like to see the home after all. Field: inviteId. */
export const stillInterested = action({ input: inviteInput, limit: answers, name: "invite.interest", role: "BUYER" }, async ({ input, user }) => {
  refresh();
  const name = await sayInterested(user.id, input.inviteId);
  return { message: `${name} knows that you're still interested` };
});

/** The seller takes back an invite nobody answered. Field: inviteId. */
export const withdrawInvite = action({ input: inviteInput, limit: answers, name: "invite.withdraw", role: "SELLER" }, async ({ input, user }) => {
  refresh();
  await withdraw(user.id, input.inviteId);
  return { message: "Invite withdrawn" };
});

/** The seller asks once more, a day after sending. Field: inviteId. */
export const remindInvite = action({ input: inviteInput, limit: answers, name: "invite.remind", role: "SELLER" }, async ({ input, user }) => {
  refresh();
  await remind(user.id, input.inviteId);
  return { message: "Reminder sent" };
});

/** The buyer has the invite on the screen. Fields: inviteId, seq (the newest line shown). */
export const seeInvite = action({ input: seenInput, limit: { max: 300, name: "invite-seen", per: 3600 }, name: "invite.seen", role: "BUYER" }, async ({ input, user }) => {
  await markSeen(user.id, input.inviteId, input.seq);
});

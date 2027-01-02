"use server";

import {
  actOnReportInput, approveDocumentInput, approveHomeInput, approveSellerInput, BADGES, dismissReportInput, endBadgeInput, endDealInput, hideProfileInput, labelOf, personInput,
  rejectDocumentInput, rejectHomeInput, rejectSellerInput, restorePersonInput, showMessageInput, showProfileInput, suspendPersonInput, suspendSellerInput, testHomeInput, uuid,
  type CaseList,
} from "@liber/validators";
import { refresh } from "next/cache";
import { after } from "next/server";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { dealsText } from "../../lib/admin-text";
import { countOf, date, money } from "../../lib/format";
import { eraseAccount } from "../account/erase";
import { fullName } from "../account/input";
import { action } from "../core/action";
import { conflict } from "../core/errors";
import { checkByHand } from "../identity/check";
import * as badges from "../verification/badges";
import * as homes from "../verification/homes";
import * as testHomes from "../verification/test-homes";
import * as accounts from "./accounts";
import * as deals from "./open-deals";
import * as reports from "./reports";
import { openSignIn, retrySignIn, updateSignIns } from "./sign-in";
import { caseFrame, caseHref } from "./waiting";

const reviews = { max: 120, name: "admin-review", per: 3600 };
const moderation = { max: 30, name: "admin-moderation", per: 3600 };

/**
 * Decides a case and says so, with the name of whoever it was about. Opened from the desk (`show` is the list it came
 * from), the next one opens, with a link back to this one in the same list. Otherwise, and as long as something else
 * about it waits, the page stays and shows the result.
 */
async function decide(adminId: string, show: CaseList | undefined, href: string, run: () => Promise<string>) {
  refresh(); // also after a refusal: then the page shows what happened in the meantime
  const before = show && await caseFrame(show, href, adminId);
  const message = await run();
  if (!before || (await caseFrame(show, href, adminId)).at) return { message };
  return { link: { href: `${href}?show=${show}`, label: "Open" }, message, next: before.next ?? "/admin" };
}

// Homes. Fields: propertyId, seen, show, and for a rejection reason and note.

export const approveHome = action({ input: approveHomeInput, limit: reviews, name: "home.approve", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, caseHref({ id: input.propertyId, kind: "HOME", person: "" }), async () => {
    const { name, owner } = await homes.approveHome(user.id, input);
    return `${owner}'s home ${name} is verified`;
  }));

/** Also takes an approval back, and gives a rejected home another reason. */
export const rejectHome = action({ input: rejectHomeInput, limit: reviews, name: "home.reject", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, caseHref({ id: input.propertyId, kind: "HOME", person: "" }), async () => {
    const { name, owner, takenBack } = await homes.rejectHome(user.id, input);
    return `${owner}'s home ${name} ${takenBack ? "is no longer verified" : "was rejected"}`;
  }));

/** Opens a home for invites without checking who owns it. Refuses outside testing mode, whatever the page shows. */
export const approveTestHome = action({ input: testHomeInput, limit: reviews, name: "home.test", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  return { message: `${(await testHomes.approveTestHome(user.id, input.propertyId)).name} is a test home now` };
});

export const endTestHome = action({ input: testHomeInput, limit: reviews, name: "home.test-end", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  return { message: `${(await testHomes.endTestHome(user.id, input.propertyId)).name} is no longer a test home` };
});

// Buyers' papers and badges. Fields: documentId, seen, show, covers, validUntil or noDate; or reason and note.

export const approveDocument = action({ input: approveDocumentInput, limit: reviews, name: "document.approve", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, caseHref({ id: input.documentId, kind: "DOCUMENT", person: "" }), async () => {
    const { changed, covers, day, name, rule } = await badges.approveDocument(user.id, input);
    const [badge, until] = [labelOf(BADGES, rule.badge), `${covers === null ? "" : `up to ${money(covers)} `}until ${date(`${day}T12:00:00Z`)}`];
    return changed ? `${name}'s badge ${badge} counts ${until} now` : `Badge given to ${name}: ${badge}, ${until}`;
  }));

export const rejectDocument = action({ input: rejectDocumentInput, limit: reviews, name: "document.reject", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, caseHref({ id: input.documentId, kind: "DOCUMENT", person: "" }), async () => {
    const { badgeEnded, name, rule } = await badges.rejectDocument(user.id, input);
    return badgeEnded ? `${name}'s badge ${labelOf(BADGES, rule.badge)} has ended` : `${name}'s ${rule.sentence} was rejected`;
  }));

export const endBadge = action({ input: endBadgeInput, limit: reviews, name: "badge.end", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  const { badge, name } = await badges.endBadge(user.id, input);
  return { message: `${name}'s badge ${badge} has ended` };
});

// Sellers' access. Fields: userId, seen, show; reason and note.

const personPage = (person: string) => caseHref({ id: person, kind: "SELLER", person });

export const approveSeller = action({ input: approveSellerInput, limit: reviews, name: "seller.approve", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, personPage(input.userId), async () => {
    const { name, restored } = await accounts.approveSeller(user.id, input);
    return restored ? `${name} can sell again` : `${name} is approved`;
  }));

export const rejectSeller = action({ input: rejectSellerInput, limit: reviews, name: "seller.reject", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, personPage(input.userId), async () => `${(await accounts.rejectSeller(user.id, input)).name} was rejected`));

export const suspendSeller = action({ input: suspendSellerInput, limit: moderation, name: "seller.suspend", role: "ADMIN" }, async ({ input, user }) => {
  const { again, name } = await accounts.suspendSeller(user.id, input);
  refresh();
  return { message: again ? `${name} waits for a decision again` : `${name}'s seller access is on hold` };
});

/** The only one here that is not for admins: a rejected seller asks once more. No fields. */
export const askForAccess = action({
  input: z.object({}), limit: { max: 3, name: "seller.ask-again", per: 7 * 86_400 }, name: "seller.ask-again", role: "SELLER",
}, async ({ user }) => {
  refresh();
  if (!await accounts.askAgain(user.id)) throw conflict("There is nothing to ask for right now.");
  return { message: "We'll look at it again and tell you here" };
});

// Buyer profiles. Fields: buyerProfileId, seen, show; reason and note.

const ownerOf = async (buyerProfileId: string) => personPage(await accounts.ownerOfProfile(buyerProfileId));

export const hideProfile = action({ input: hideProfileInput, limit: moderation, name: "profile.hide", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, await ownerOf(input.buyerProfileId), async () => {
    const { again, name } = await accounts.hideProfile(user.id, input);
    return `${name}'s profile ${again ? "stays" : "is"} hidden`;
  }));

export const showProfile = action({ input: showProfileInput, limit: reviews, name: "profile.show", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, await ownerOf(input.buyerProfileId), async () => `${(await accounts.showProfile(user.id, input)).name}'s profile is no longer hidden`));

// Accounts. Field: userId; seen; reason and note; name.

/**
 * Supabase hears about it before the answer goes out, so that the page says how it is. What takes longer goes on without
 * anybody waiting for it, and what fails is tried again by the clock (jobs.ts).
 */
async function tellSignIn(userId: string) {
  const telling = updateSignIns({ deadline: Date.now() + 10_000, userId }).catch(() => undefined);
  after(() => telling);
  await Promise.race([telling, sleep(4_000, undefined, { ref: false })]);
}

export const suspendPerson = action({ input: suspendPersonInput, limit: moderation, name: "person.suspend", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  const { ended, name } = await accounts.suspendPerson(user.id, input);
  await tellSignIn(input.userId);
  const also = dealsText(ended);
  return { message: also ? `${name} is suspended, ${also} ended` : `${name} is suspended` };
});

export const restorePerson = action({ input: restorePersonInput, limit: moderation, name: "person.restore", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  const { name } = await accounts.restorePerson(user.id, input);
  await tellSignIn(input.userId);
  return { message: `${name}'s account is active again` };
});

/** For good: nobody can bring it back. */
export const deletePerson = action({ input: restorePersonInput, limit: moderation, name: "person.delete", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  await eraseAccount(input.userId, user.id, input.seen);
  return { message: "The account is deleted" };
});

/** `seen` is the name the page showed. */
export const changeName = action({
  input: z.object({ name: fullName, seen: z.string().max(200), userId: uuid }), limit: moderation, name: "person.rename", role: "ADMIN",
}, async ({ input, user }) => {
  refresh();
  return { message: `The name is ${(await accounts.renamePerson(user.id, input)).name} now` };
});

export const updateSignIn = action({ input: personInput, limit: moderation, name: "person.sign-in", role: "ADMIN" }, async ({ input }) => {
  refresh();
  const { failed } = await retrySignIn(input.userId);
  if (failed) throw conflict("The login service still doesn't answer. We keep trying for the next hours.");
  if (await openSignIn(input.userId)) throw conflict("The login service is being told right now. Look again in a minute.");
  return { message: "The login service is up to date" };
});

export const makeAdmin = action({ input: personInput, limit: moderation, name: "admin.add", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  const { kept, name } = await accounts.addAdmin(user.id, input.userId);
  return { message: kept ? `${name} stays an admin` : `${name} is an admin now` };
});

export const removeAdmin = action({ input: personInput, limit: moderation, name: "admin.remove", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  return { message: `${(await accounts.removeAdmin(user.id, input.userId)).name} is no longer an admin` };
});

/** After a look at the ID itself: for whoever doesn't want Stripe to compare their face. */
export const markIdChecked = action({ input: z.object({ name: fullName, userId: uuid }), limit: moderation, name: "identity.by-hand", role: "ADMIN" }, async ({ input: { name, userId }, user }) => {
  refresh();
  await checkByHand(user.id, userId, name);
  return { message: `The ID of ${name} is verified` };
});

export const resetLoginCode = action({ input: personInput, limit: moderation, name: "admin.code-reset", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  return { message: `${(await accounts.resetLoginCode(user.id, input.userId)).name} sets up a new login code next time` };
});

/** Ends what testing mode left behind: the admin role of everybody nobody has chosen. No fields. */
export const keepOnlyMe = action({ input: z.object({}), limit: moderation, name: "admin.keep-only-me", role: "ADMIN" }, async ({ user }) => {
  refresh();
  const { removed } = await accounts.keepOnlyMe(user.id);
  return { message: removed ? countOf(removed, "person is no longer an admin", "people are no longer admins") : "You stay an admin" };
});

/** One invite or chat. Fields: inviteId, reason, note. */
export const endDeal = action({ input: endDealInput, limit: moderation, name: "deal.end", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  const { home, what } = await deals.endDeal(user.id, input);
  return { message: `The ${what === "invite" ? "invite for" : "chat about"} ${home} has ended` };
});

// Reports. Fields: reportId, seen, show; reason and note; steps.

const reportPage = (id: string) => caseHref({ id, kind: "REPORT", person: "" });

/** Nothing happens to anybody, so it counts like a review. */
export const dismissReport = action({ input: dismissReportInput, limit: reviews, name: "report.dismiss", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, reportPage(input.reportId), async () => {
    const { name, shown } = await reports.dismissReport(user.id, input);
    return `The report about ${name} is dismissed${shown ? `, and the ${shown} shows again` : ""}`;
  }));

export const actOnReport = action({ input: actOnReportInput, limit: moderation, name: "report.act", role: "ADMIN" }, async ({ input, user }) =>
  decide(user.id, input.show, reportPage(input.reportId), async () => {
    const { name, person, what } = await reports.actOnReport(user.id, input);
    if (input.steps.includes("SUSPEND")) await tellSignIn(person);
    return `The report about ${name} is decided: you ${what}`;
  }));

export const showMessage = action({ input: showMessageInput, limit: moderation, name: "report.show", role: "ADMIN" }, async ({ input, user }) => {
  refresh();
  await reports.showMessage(user.id, input);
  return { message: "The message shows again" };
});

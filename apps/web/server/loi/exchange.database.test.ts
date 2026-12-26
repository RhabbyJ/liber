import { EMPTY_TERMS, LOI_RESPONSE_HOURS, NO_CONTACT, NO_OWN_COSTS, readTerms, type LoiTerms } from "@liber/validators";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endDeals } from "../deals/deals";
import { person, refusal, undone, waitingDeal } from "../test/database";
import { endLetter } from "./answer";
import { discardDraft, saveDraft } from "./draft";
import { lettersOf } from "./letters";
import { lettersIn, linesIn, noticesOf, openDeal, pass, READY, seen, sentLetter, submit, write } from "./letters.test-helper";
import { saveOwnCosts } from "./own-costs";
import { sendLetter } from "./send";
import { startLetter } from "./start";
import { answered, threadOf } from "./thread";

afterEach(() => vi.unstubAllEnvs());

describe("beginning a letter", () => {
  it("is the buyer's, stays unknown to the seller, and happens once", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    expect(await refusal(tx, () => startLetter(sellerId, conversationId))).toMatchObject({ code: "CONFLICT" });

    const id = await startLetter(buyerId, conversationId);
    expect(await startLetter(buyerId, conversationId)).toBe(id);
    // Nothing is written yet, so it is in nobody's list.
    expect((await lettersOf(buyerId, [conversationId])).size).toBe(0);

    await write(tx, buyerId, id, READY);
    expect((await lettersOf(buyerId, [conversationId])).get(conversationId)).toMatchObject({ href: `/negotiations/${id}`, label: "Not submitted yet", turn: "you" });
    expect((await lettersOf(sellerId, [conversationId])).size).toBe(0);
    expect(await refusal(tx, () => threadOf(tx, sellerId, { letterId: id }))).toMatchObject({ code: "NOT_FOUND" });
    expect([await linesIn(tx, conversationId), await noticesOf(tx, sellerId)]).toEqual([[], []]);
  }));

  it("takes a deal the buyer has replied to, that is not over and not paused", () => undone(async (tx) => {
    const waiting = await waitingDeal(tx);
    expect(await refusal(tx, () => startLetter(waiting.buyerId, waiting.conversationId))).toMatchObject({ code: "DEAL_CLOSED", message: "Reply to keep this invite open." });

    const paused = await openDeal(tx);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: paused.sellerId } });
    expect(await refusal(tx, () => startLetter(paused.buyerId, paused.conversationId))).toMatchObject({ code: "DEAL_CLOSED" });

    const over = await openDeal(tx);
    await endDeals(tx, { actorId: over.sellerId, inviteIds: [over.inviteId], reason: "CLOSED_BY_SELLER" });
    expect(await refusal(tx, () => startLetter(over.buyerId, over.conversationId))).toMatchObject({ code: "DEAL_CLOSED", message: "The other person ended this chat." });
  }));

  it("does not exist for strangers, admins and people the feature is off for", () => undone(async (tx) => {
    const { conversationId, letterId } = await sentLetter(tx);
    const stranger = await person(tx, ["ADMIN", "BUYER", "SELLER"]);
    const { buyerId } = await openDeal(tx);
    const tries = (userId: string) => [
      () => startLetter(userId, conversationId), () => threadOf(tx, userId, { letterId }), () => saveDraft(userId, letterId, { sequence: 1, terms: READY, version: 0 }),
      () => sendLetter(userId, { actionId: randomUUID(), letterId, sequence: 1, version: 1 }), async () => endLetter(userId, "agree", await seen(tx, letterId)),
      async () => endLetter(userId, "withdraw", await seen(tx, letterId)), () => discardDraft(userId, letterId), () => saveOwnCosts(userId, letterId, NO_OWN_COSTS),
    ];
    for (const userId of [stranger, buyerId]) for (const attempt of tries(userId)) expect(await refusal(tx, attempt)).toMatchObject({ code: "NOT_FOUND" });

    const mine = await sentLetter(tx);
    vi.stubEnv("LIBER_LOI_V1_COHORT_USER_IDS", `${mine.buyerId},${stranger}`); // not the seller
    const off = [
      () => startLetter(mine.buyerId, mine.conversationId), () => threadOf(tx, mine.buyerId, mine), () => saveDraft(mine.buyerId, mine.letterId, { sequence: 1, terms: READY, version: 0 }),
      () => discardDraft(mine.buyerId, mine.letterId), () => saveOwnCosts(mine.buyerId, mine.letterId, NO_OWN_COSTS),
    ];
    for (const attempt of off) expect(await refusal(tx, attempt)).toMatchObject({ code: "NOT_FOUND" });
    expect((await lettersOf(mine.buyerId, [mine.conversationId])).size).toBe(0);
    vi.stubEnv("LIBER_LOI_V1_COHORT_USER_IDS", `${mine.buyerId},${mine.sellerId}`);
    expect((await lettersOf(mine.buyerId, [mine.conversationId])).size).toBe(1);
  }));
});

describe("a first letter", () => {
  it("is exactly the saved draft, with 48 hours to respond", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    const version = await write(tx, buyerId, letterId, { ...READY, special: "The swing in the garden stays." });
    const press = { actionId: randomUUID(), letterId, sequence: 0, version };
    const sent = await sendLetter(buyerId, press);

    const { letter, versions: [first, ...none] } = await threadOf(tx, sellerId, { letterId });
    expect(none).toEqual([]);
    expect(sent).toEqual({ letterId, to: "Nora E.", until: first!.deadline });
    expect(first).toMatchObject({ author: "BUYER", ended: null, number: 1, terms: { ...READY, special: "The swing in the garden stays." } });
    expect(first!.deadline.getTime() - first!.sentAt.getTime()).toBe(LOI_RESPONSE_HOURS * 3_600_000);
    expect(letter.status).toBe("AWAITING_SELLER_RESPONSE");
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED"]);
    expect([await noticesOf(tx, sellerId), await noticesOf(tx, buyerId)]).toEqual([["Maya R. sent you a letter of intent"], []]);
    expect(await tx.loiDraft.count({ where: { ownerUserId: buyerId } })).toBe(0);
    expect((await lettersOf(sellerId, [conversationId])).get(conversationId)).toMatchObject({ deadline: first!.deadline.toISOString(), label: "Your turn to answer", price: 1_100_000, turn: "you" });
    expect((await lettersOf(buyerId, [conversationId])).get(conversationId)).toMatchObject({ label: "Waiting for an answer", turn: "them" });

    // The same press again changes nothing; another one is told that things have moved on.
    expect(await sendLetter(buyerId, press)).toEqual(sent);
    expect(await refusal(tx, () => sendLetter(buyerId, { ...press, actionId: randomUUID() }))).toMatchObject({
      code: "CONFLICT", message: "Your letter was not submitted. You sent a newer version from another tab or device.",
    });
    expect([await lettersIn(tx, conversationId), await noticesOf(tx, sellerId)]).toMatchObject([[{ currentSequence: 1 }], [expect.anything()]]);
  }));

  it("can be saved unfinished, but says what is missing when it is submitted", () => undone(async (tx) => {
    const { buyerId, conversationId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    const version = await write(tx, buyerId, letterId, { ...READY, buyerName: "", city: null, price: null });
    const error = await refusal(tx, () => sendLetter(buyerId, { actionId: randomUUID(), letterId, sequence: 0, version }));
    expect(error).toMatchObject({ code: "INVALID", errors: { buyerName: expect.any(String), city: expect.any(String), price: "Enter a price." } });
    expect(error.message).toMatch(/^Your letter was not submitted\. 3 lines need another look\. /);
    expect(await tx.loiDraft.count({ where: { ownerUserId: buyerId } })).toBe(1);
  }));

  it("never says what only the seller can say", () => undone(async (tx) => {
    const { buyerId, letterId } = await sentLetter(tx, { death: { answer: "NO", fromSeller: true } });
    const [{ terms }] = (await threadOf(tx, buyerId, { letterId })).versions;
    expect(terms.death).toBeNull();
  }));

  it("needs a pre-approval when it is paid with a loan, and says which part is missing", () => undone(async (tx) => {
    const { buyerId, conversationId, profileId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    const loan: LoiTerms = {
      ...READY, appraisalDays: 17, down: { bps: 2_000 }, financing: { loan: "CONVENTIONAL", note: "", type: "LOAN" }, lender: { ...NO_CONTACT, email: "ann@bank.example", name: "Ann Lender" }, loanDays: 17,
    };
    const version = await write(tx, buyerId, letterId, loan);
    const send = () => sendLetter(buyerId, { actionId: randomUUID(), letterId, sequence: 0, version });
    const why = async () => (await refusal(tx, send)) as Error & { code: string };
    const paper = (reviewStatus: "APPROVED" | "PENDING" | "REJECTED" | "WITHDRAWN", ago = 0) => tx.verificationDocument.create({
      data: { buyerProfileId: profileId, documentType: "PRE_APPROVAL", reviewStatus, storagePath: randomUUID(), uploadedAt: new Date(Date.now() - ago), userId: buyerId }, select: { id: true },
    });
    const badge = (data: object) => tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, ...data }, select: { id: true } });

    expect(await why()).toMatchObject({ code: "PRE_APPROVAL_MISSING", message: "Your letter was not submitted. To pay with a loan, upload the pre-approval letter from your lender." });
    await paper("WITHDRAWN", 4_000);
    expect((await why()).message).toMatch(/You withdrew your pre-approval letter\./);
    await paper("REJECTED", 3_000);
    expect((await why()).message).toMatch(/Your pre-approval letter was not approved\./);
    const { id: approved } = await paper("APPROVED", 2_000);
    // Approved once, but the day it counted until has passed, although no clean-up has run yet.
    const { id: old } = await badge({ evidenceDocumentId: approved, expiresAt: new Date(Date.now() - 1_000) });
    expect((await why()).message).toMatch(/Your pre-approval has expired\./);
    await tx.buyerBadge.update({ data: { endedAt: new Date(), endedReason: "The lender took it back.", status: "REVOKED" }, where: { id: old } });
    expect((await why()).message).toMatch(/Your pre-approval no longer counts\./);
    // A badge from testing mode opens nothing while that is off.
    const { id: test } = await badge({ expiresAt: new Date(Date.now() + 86_400_000), isTest: true });
    expect((await why()).code).toBe("PRE_APPROVAL_MISSING");
    await tx.buyerBadge.delete({ where: { id: test } });
    expect(await tx.loiDraft.count({ where: { ownerUserId: buyerId } })).toBe(1);

    await tx.$executeRaw`SAVEPOINT waiting`;
    await paper("PENDING");
    expect(await send()).toMatchObject({ letterId });
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT waiting`;
    // A larger down payment can carry a higher price than the lender wrote down.
    const { id: valid } = await badge({ coversBudget: 10_000, expiresAt: new Date(Date.now() + 86_400_000) });
    expect(await send()).toMatchObject({ letterId });

    // The same for saying yes to a loan, whoever wrote the version. A no needs nothing.
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    await tx.buyerBadge.update({ data: { endedAt: new Date(), endedReason: "The lender took it back.", status: "REVOKED" }, where: { id: valid } });
    expect(await refusal(tx, async () => endLetter(buyerId, "agree", await seen(tx, letterId)))).toMatchObject({
      code: "PRE_APPROVAL_MISSING", message: "Nothing was agreed. Your pre-approval no longer counts. To pay with a loan, upload a current one.",
    });
    await paper("PENDING");
    expect(await endLetter(buyerId, "agree", await seen(tx, letterId))).toEqual({ who: "Nora E." });
  }));
});

describe("answering", () => {
  it("alternates, and only what the writer may change is changed", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx, { death: null });
    expect((await refusal(tx, () => submit(tx, sellerId, letterId))).message).toMatch(/^Your counter was not submitted\. Nothing is different yet\./);

    await submit(tx, sellerId, letterId, { buyerName: "Somebody Else", closingDays: 21, death: { answer: "NO", fromSeller: false }, financing: { loan: "FHA", note: "", type: "LOAN" } });
    const second = (await threadOf(tx, buyerId, { letterId })).versions.at(-1)!;
    expect(second).toMatchObject({ author: "SELLER", number: 2, terms: { buyerName: "Maya Rivera", closingDays: 21, death: { answer: "NO", fromSeller: true }, financing: { type: "CASH" } } });

    // The buyer's counter keeps what the seller disclosed, whatever the browser sent.
    await submit(tx, buyerId, letterId, { death: { answer: "YES", fromSeller: true }, special: "Keep the piano." });
    const third = (await threadOf(tx, sellerId, { letterId })).versions.at(-1)!;
    expect(third).toMatchObject({ author: "BUYER", number: 3, terms: { death: { answer: "NO" }, special: "Keep the piano." } });
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_COUNTERED", "LOI_COUNTERED"]);
    expect(await noticesOf(tx, sellerId)).toEqual(["Maya R. sent you a counter"]);
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ currentSequence: 3, status: "AWAITING_SELLER_RESPONSE" }]);
  }));

  it("agrees to the version on the screen and to nothing else", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    const old = await seen(tx, letterId);
    expect(await refusal(tx, async () => endLetter(buyerId, "agree", old))).toMatchObject({ code: "CONFLICT", message: "Nothing was agreed. It is Nora's turn to answer." });
    expect(await refusal(tx, async () => endLetter(sellerId, "withdraw", old))).toMatchObject({ code: "CONFLICT" });
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    const failed = { agree: "Nothing was agreed.", decline: "The letter was not declined.", withdraw: "The letter was not withdrawn." };
    for (const how of ["agree", "decline", "withdraw"] as const) {
      expect(await refusal(tx, () => endLetter(buyerId, how, old))).toMatchObject({ code: "CONFLICT", message: `${failed[how]} Nora sent a new version. Here it is.` });
    }

    const press = await seen(tx, letterId);
    expect(await endLetter(buyerId, "agree", press)).toEqual({ who: "Nora E." });
    expect(await endLetter(buyerId, "agree", press)).toEqual({ who: "Nora E." });
    expect(await refusal(tx, () => endLetter(buyerId, "decline", press))).toMatchObject({ code: "CONFLICT" });
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ closedReason: "TERMS_ALIGNED", status: "TERMS_ALIGNED" }]);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_COUNTERED", "LOI_AGREED"]);
    expect((await noticesOf(tx, sellerId)).at(-1)).toBe("Maya R. agreed to your terms");
    // Nothing follows on aligned terms.
    for (const userId of [buyerId, sellerId]) expect((await refusal(tx, () => submit(tx, userId, letterId, { closingDays: 60 }))).message).toMatch(/agreed on the terms\. They can't be changed anymore\.$/);
  }));

  it("can be declined or taken back, which leaves the conversation open", () => undone(async (tx) => {
    const declined = await sentLetter(tx);
    expect(await endLetter(declined.sellerId, "decline", await seen(tx, declined.letterId))).toEqual({ who: "Maya R." });
    expect(await noticesOf(tx, declined.buyerId)).toEqual(["Nora E. declined your letter of intent"]);
    expect((await lettersOf(declined.buyerId, [declined.conversationId])).get(declined.conversationId)).toMatchObject({ deadline: null, label: "Declined", turn: null });

    const withdrawn = await sentLetter(tx);
    expect(await endLetter(withdrawn.buyerId, "withdraw", await seen(tx, withdrawn.letterId))).toEqual({ who: "Nora E." });
    expect((await noticesOf(tx, withdrawn.sellerId)).at(-1)).toBe("Maya R. withdrew their letter of intent");
    for (const [deal, why] of [[declined, "You declined the letter."], [withdrawn, "Maya withdrew the letter."]] as const) {
      expect(await tx.invite.findUniqueOrThrow({ select: { endedAt: true }, where: { id: deal.inviteId } })).toEqual({ endedAt: null });
      expect(await refusal(tx, async () => endLetter(deal.sellerId, "agree", await seen(tx, deal.letterId)))).toMatchObject({ code: "CONFLICT", message: `Nothing was agreed. ${why}` });
      // Whoever was writing a counter in that moment learns that it went nowhere, and why.
      expect(await refusal(tx, () => submit(tx, deal.sellerId, deal.letterId, { closingDays: 45 }))).toMatchObject({ code: "CONFLICT", message: `Your counter was not submitted. ${why}` });
    }
  }));

  it("waits while a review pauses the deal, except for a no", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    expect(await refusal(tx, async () => endLetter(sellerId, "agree", await seen(tx, letterId)))).toMatchObject({ code: "DEAL_CLOSED", message: expect.stringContaining("Your seller account is on hold") });
    expect(await refusal(tx, () => submit(tx, sellerId, letterId, { closingDays: 45 }))).toMatchObject({ code: "DEAL_CLOSED" });
    expect(await endLetter(buyerId, "withdraw", await seen(tx, letterId))).toEqual({ who: "Nora E." });
  }));

  it("stops for both when the deal ends", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, letterId, sellerId } = await sentLetter(tx);
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "HOME_ARCHIVED" });
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ status: "READ_ONLY" }]);
    expect((await threadOf(tx, buyerId, { letterId })).versions[0]).toMatchObject({ ended: { how: "STOPPED" } });
    expect(await refusal(tx, () => submit(tx, buyerId, letterId, { closingDays: 45 }))).toMatchObject({ code: "DEAL_CLOSED", message: "Your letter was not submitted. This home is no longer available." });
    expect(await refusal(tx, async () => endLetter(sellerId, "decline", await seen(tx, letterId)))).toMatchObject({ code: "DEAL_CLOSED" });
  }));
});

describe("going on", () => {
  it("corrects an unanswered version in one step", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    expect((await refusal(tx, () => submit(tx, buyerId, letterId))).message).toMatch(/Nothing is different yet\./);
    const { letterId: corrected } = await submit(tx, buyerId, letterId, { closingDays: 45 });
    expect(await lettersIn(tx, conversationId)).toMatchObject([
      { attempt: 1, closedReason: "WITHDRAWN", id: letterId, status: "WITHDRAWN" }, { attempt: 2, currentSequence: 1, id: corrected, status: "AWAITING_SELLER_RESPONSE" },
    ]);
    // Either address leads to the same exchange. The seller hears of a letter, not of a withdrawal.
    for (const id of [letterId, corrected]) {
      expect((await threadOf(tx, sellerId, { letterId: id })).versions).toMatchObject([{ ended: { how: "REPLACED" }, number: 1 }, { ended: null, number: 2, terms: { closingDays: 45 } }]);
    }
    expect(await noticesOf(tx, sellerId)).toEqual(["Maya R. corrected their letter of intent"]);
    // At the address it always had: a page that is open there says it itself, and the bell keeps quiet.
    expect(await tx.notification.findMany({ select: { href: true }, where: { type: "LOI_RECEIVED", userId: sellerId } })).toEqual([{ href: `/negotiations/${letterId}` }]);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_CORRECTED"]);
    // Nobody can answer the version that was replaced.
    expect(await refusal(tx, () => endLetter(sellerId, "agree", { actionId: randomUUID(), letterId, sequence: 1 }))).toMatchObject({ code: "CONFLICT" });
  }));

  it("lets a seller correct a counter, on top of the buyer's version", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    await submit(tx, sellerId, letterId, { price: 118_000_000 });
    const { letterId: corrected } = await submit(tx, sellerId, letterId, { closingDays: 21 });
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ status: "WITHDRAWN" }, { currentSequence: 2, id: corrected, status: "AWAITING_BUYER_RESPONSE" }]);

    const { versions } = await threadOf(tx, buyerId, { letterId: corrected });
    // The buyer's version opens the new letter too, but it is still their first one.
    expect(versions.map(({ author, ended, number }) => [number, author, ended?.how])).toEqual([[1, "BUYER", "ANSWERED"], [2, "SELLER", "REPLACED"], [3, "SELLER", undefined]]);
    expect(versions[2]!.terms).toMatchObject({ closingDays: 21, price: 118_000_000 });
    // Held against what the buyer wrote, so the price is still a change.
    expect(answered(versions, versions[2]!)).toBe(versions[0]);
    await endLetter(buyerId, "agree", await seen(tx, corrected));
  }));

  it.each(["decline", "withdraw"] as const)("lets the buyer begin again after a %s, not the seller", (how) => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    await endLetter(how === "decline" ? sellerId : buyerId, how, await seen(tx, letterId));
    expect(await refusal(tx, () => submit(tx, sellerId, letterId, { closingDays: 45 }))).toMatchObject({ code: "CONFLICT" });
    const { letterId: again } = await submit(tx, buyerId, letterId, { price: 115_000_000 });
    expect(again).not.toBe(letterId);
    expect((await threadOf(tx, sellerId, { letterId: again })).versions).toMatchObject([
      { ended: { how: how === "decline" ? "DECLINED" : "WITHDRAWN" }, number: 1 }, { number: 2, terms: { buyerName: "Maya Rivera", price: 115_000_000 } },
    ]);
    expect(await startLetter(buyerId, conversationId)).toBe(again);
    expect((await lettersOf(sellerId, [conversationId])).get(conversationId)).toMatchObject({ id: again, price: 1_150_000 });
  }));

  it("lets either side go on when the time ran out, also with the same terms and before the clean-up has run", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    await pass(tx, letterId);
    expect((await lettersOf(sellerId, [conversationId])).get(conversationId)).toMatchObject({ label: "Expired", turn: null });
    for (const how of ["agree", "decline"] as const) expect(await refusal(tx, async () => endLetter(sellerId, how, await seen(tx, letterId)))).toMatchObject({ code: "LETTER_EXPIRED" });

    // The seller cannot agree any more, but can put the same terms back on the table.
    const { letterId: second } = await submit(tx, sellerId, letterId);
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ closedReason: "RESPONSE_EXPIRED", status: "EXPIRED" }, { currentSequence: 2, status: "AWAITING_BUYER_RESPONSE" }]);
    expect((await threadOf(tx, buyerId, { letterId })).versions.map(({ author, ended }) => [author, ended?.how])).toEqual([["BUYER", "EXPIRED"], ["SELLER", undefined]]);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_EXPIRED", "LOI_COUNTERED"]);
    expect(await noticesOf(tx, buyerId)).toEqual(["Nora E. proposes the same terms again"]);

    await pass(tx, second);
    const { letterId: third } = await submit(tx, buyerId, second, { closingDays: 21 });
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ status: "EXPIRED" }, { status: "EXPIRED" }, { currentSequence: 1, id: third, status: "AWAITING_SELLER_RESPONSE" }]);
    expect((await threadOf(tx, buyerId, { letterId: third })).versions.map(({ number }) => number)).toEqual([1, 2, 3]);
  }));
});

describe("the same terms once more", () => {
  it("go out without the editor when the time ran out, and what was written beside them stays", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    await write(tx, sellerId, letterId, { ...READY, price: 120_000_000 });
    const again = async (userId: string, id: string) => sendLetter(userId, { ...await seen(tx, id), version: null });
    expect((await refusal(tx, () => again(sellerId, letterId))).message).toMatch(/^Your counter was not submitted\./);
    expect((await refusal(tx, () => again(buyerId, letterId))).message).toBe("Your letter was not submitted. It is Nora's turn to answer.");

    await pass(tx, letterId);
    const { letterId: second } = await again(sellerId, letterId);
    const { versions } = await threadOf(tx, buyerId, { letterId });
    expect(versions).toMatchObject([{ author: "BUYER", ended: { how: "EXPIRED" } }, { author: "SELLER", ended: null, letterId: second, terms: { price: 110_000_000 } }]);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_EXPIRED", "LOI_COUNTERED"]);
    expect(await noticesOf(tx, buyerId)).toEqual(["Nora E. proposes the same terms again"]);
    expect(await tx.loiDraft.count({ where: { ownerUserId: sellerId } })).toBe(1);

    await pass(tx, second);
    const { letterId: third } = await again(buyerId, second);
    expect((await threadOf(tx, sellerId, { letterId: third })).versions.at(-1)).toMatchObject({ author: "BUYER", number: 3, terms: { buyerName: "Maya Rivera", price: 110_000_000 } });
    await endLetter(sellerId, "agree", await seen(tx, third));
  }));

  it("are the buyer's only with a pre-approval that still counts", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    const loan: Partial<LoiTerms> = {
      appraisalDays: 17, down: { bps: 2_000 }, financing: { loan: "CONVENTIONAL", note: "", type: "LOAN" }, lender: { ...NO_CONTACT, email: "ann@bank.example", name: "Ann Lender" }, loanDays: 17,
    };
    const { id: profileId } = await tx.buyerProfile.findUniqueOrThrow({ select: { id: true }, where: { userId: buyerId } });
    const { id } = await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, expiresAt: new Date(Date.now() + 86_400_000) }, select: { id: true } });
    const { letterId: second } = await submit(tx, buyerId, letterId, loan);
    await submit(tx, sellerId, second, { closingDays: 45 });
    await pass(tx, second);
    await tx.buyerBadge.update({ data: { endedAt: new Date(), endedReason: "The lender took it back.", status: "REVOKED" }, where: { id } });
    expect(await refusal(tx, async () => sendLetter(buyerId, { ...await seen(tx, second), version: null }))).toMatchObject({
      code: "PRE_APPROVAL_MISSING", message: "Your letter was not submitted. Your pre-approval no longer counts. To pay with a loan, upload a current one.",
    });
  }));
});

describe("a draft", () => {
  it("belongs to its writer alone, and another device never overwrites it", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    const save = (closingDays: number, version: number) => saveDraft(sellerId, letterId, { sequence: 1, terms: { ...READY, closingDays }, version });
    const first = await write(tx, sellerId, letterId, { ...READY, closingDays: 40 });
    const second = await write(tx, sellerId, letterId, { ...READY, closingDays: 41 });
    expect(second).toBeGreaterThan(first);
    // The answer to the last request got lost, so it comes again.
    expect(await save(41, first)).toEqual({ version: second });
    // The phone still has the first draft open.
    expect(await save(50, first)).toMatchObject({ newer: { terms: { closingDays: 41 }, version: second } });
    expect(await save(50, 0)).toMatchObject({ newer: { version: second } });
    expect(await save(50, second)).toEqual({ version: expect.any(Number) });

    const { versions } = await threadOf(tx, buyerId, { letterId });
    expect(versions).toHaveLength(1);
    expect(await tx.loiDraft.findMany({ select: { ownerUserId: true, terms: true } , where: { negotiationId: letterId } })).toMatchObject([{ ownerUserId: sellerId, terms: { closingDays: 50 } }]);
    // Only the version somebody has seen can be submitted.
    expect(await refusal(tx, () => sendLetter(sellerId, { actionId: randomUUID(), letterId, sequence: 1, version: second }))).toMatchObject({ code: "DRAFT_GONE" });
  }));

  it("is never taken for one that was thrown away", () => undone(async (tx) => {
    const { letterId, sellerId } = await sentLetter(tx);
    const before = await write(tx, sellerId, letterId, { ...READY, price: 120_000_000 });
    const { gone } = await discardDraft(sellerId, letterId);
    const after = await write(tx, sellerId, letterId, { ...READY, closingDays: 60 });
    // So a browser knows which pages it may still believe.
    expect([before, gone, after]).toEqual([before, gone, after].sort((a, b) => a - b));
    expect(new Set([before, gone, after]).size).toBe(3);
    expect(await refusal(tx, () => sendLetter(sellerId, { actionId: randomUUID(), letterId, sequence: 1, version: before }))).toMatchObject({ code: "DRAFT_GONE" });
  }));

  it("is not lost when the letter changes underneath, and is only saved on the newest letter", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    const version = await write(tx, sellerId, letterId, { ...READY, price: 120_000_000 });
    const { letterId: corrected } = await submit(tx, buyerId, letterId, { closingDays: 45 });
    expect(await refusal(tx, () => saveDraft(sellerId, letterId, { sequence: 1, terms: READY, version }))).toMatchObject({ code: "LETTER_CHANGED" });
    const [draft] = await tx.loiDraft.findMany({ select: { basedOnSequence: true, terms: true }, where: { ownerUserId: sellerId } });
    expect([draft!.basedOnSequence, readTerms(draft!.terms).price]).toEqual([1, 120_000_000]);
    // Once it is saved on the new letter, the old one is not needed any more.
    await write(tx, sellerId, corrected, { ...READY, closingDays: 45, price: 120_000_000 });
    expect(await tx.loiDraft.findMany({ select: { negotiationId: true }, where: { ownerUserId: sellerId } })).toEqual([{ negotiationId: corrected }]);
  }));

  it("comes to another device on top of the newest version, like to a page", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    const version = await write(tx, buyerId, letterId, { ...READY, price: 112_000_000 });
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    // As it was saved, it would put the closing back without anybody saying so.
    expect(await saveDraft(buyerId, letterId, { sequence: 2, terms: READY, version: 0 })).toMatchObject({ newer: { terms: { closingDays: 45, price: 112_000_000 }, version } });
  }));

  it("stays when the time runs out, and becomes the next version", () => undone(async (tx) => {
    const { letterId, sellerId } = await sentLetter(tx);
    const version = await write(tx, sellerId, letterId, { ...READY, closingDays: 60 });
    await pass(tx, letterId);
    const sent = await sendLetter(sellerId, { actionId: randomUUID(), letterId, sequence: 1, version });
    expect((await threadOf(tx, sellerId, sent)).versions.at(-1)).toMatchObject({ author: "SELLER", ended: null, terms: { closingDays: 60 } });
  }));

  it("reads terms that were saved before a term existed", () => undone(async (tx) => {
    const { letterId, sellerId } = await sentLetter(tx);
    await write(tx, sellerId, letterId, READY);
    await tx.$executeRaw`UPDATE public."LoiDraft" SET terms = terms - 'vesting' WHERE "ownerUserId" = ${sellerId}::uuid`;
    const { terms } = await tx.loiDraft.findFirstOrThrow({ select: { terms: true }, where: { ownerUserId: sellerId } });
    expect(readTerms(terms).vesting).toBe(EMPTY_TERMS.vesting);
  }));
});

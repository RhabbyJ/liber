import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { dayKey } from "../../lib/format";
import { suspendSeller } from "../admin/accounts";
import { reportedPage } from "../admin/fixtures.test-helper";
import { personPage } from "../admin/person";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, person, seller, undone, waitingDeal, write } from "../test/database";
import { isStillTrue, type STILL_TRUE } from "./wanted";

/** Something a mail is about, and how it stops being so. */
type Case = (tx: Tx) => Promise<{ over: () => Promise<unknown>; subjectId?: string; userId: string }>;

const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);

async function openDeal(tx: Tx) {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  return deal;
}
const end = (tx: Tx, { inviteId, sellerId }: { inviteId: string; sellerId: string }, reason: "BLOCKED" | "WITHDRAWN" = "BLOCKED") =>
  endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason });

const access = (before: "APPROVED" | "REJECTED" | "SUSPENDED", after: typeof before): Case => async (tx) => {
  const userId = await seller(tx);
  const set = (status: typeof before) => tx.sellerAccess.update({ data: { status }, where: { userId } });
  await set(before);
  return { over: () => set(after), userId };
};
const profile = (before: Date | null, after: Date | null): Case => async (tx) => {
  const { profileId, userId } = await buyer(tx);
  const set = (hiddenAt: Date | null) => tx.buyerProfile.update({ data: { hiddenAt }, where: { id: profileId } });
  await set(before);
  return { over: () => set(after), userId };
};
const away = (status: "ACTIVE" | "PAUSED"): Case => async (tx) => {
  const { profileId, userId } = await buyer(tx, "Maya Rivera", { lastRefreshedAt: inHours(-31 * 24), pausedAt: status === "PAUSED" ? new Date() : null, status });
  return { over: () => tx.user.update({ data: { lastActiveAt: new Date() }, where: { id: userId } }), subjectId: `${profileId}:Nov 24, 2026`, userId };
};
const badge = (over: Parameters<Tx["buyerBadge"]["update"]>[0]["data"]): Case => async (tx) => {
  const { profileId, userId } = await buyer(tx);
  const { id } = await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, expiresAt: inHours(24) } });
  return { over: () => tx.buyerBadge.update({ data: over, where: { id } }), subjectId: id, userId };
};
type OpenDeal = Awaited<ReturnType<typeof openDeal>>;
/** One that is done ends in half an hour, so everything said until now was said before it. */
async function addTour(tx: Tx, { buyerId, conversationId, sellerId }: OpenDeal, status: "CONFIRMED" | "DECLINED" | "DONE" | "PROPOSED") {
  const decided = status === "PROPOSED" ? {} : { decidedAt: new Date(), decidedByUserId: buyerId };
  const { id } = await tx.tour.create({
    data: {
      clientActionId: randomUUID(), conversationId, durationMinutes: 30, proposedByUserId: sellerId, slots: [inHours(-2), inHours(24)],
      startsAt: status === "CONFIRMED" ? inHours(24) : status === "DONE" ? inHours(0) : null, status, ...decided,
    },
  });
  return id;
}
const tour = (status: Parameters<typeof addTour>[2], over: (tx: Tx, id: string, deal: OpenDeal) => Promise<unknown>): Case => async (tx) => {
  const deal = await openDeal(tx);
  const id = await addTour(tx, deal, status);
  return { over: () => over(tx, id, deal), subjectId: id, userId: deal.buyerId };
};
const writeAfterwards = (tx: Tx, conversationId: string, senderUserId: string) => tx.message.create({
  data: { body: "Thank you for the tour.", clientMessageId: randomUUID(), conversationId, createdAt: inHours(1), kind: "FREE_TEXT", senderUserId },
});

/** A letter the buyer sent, so the seller has to answer. */
async function letter(tx: Tx, { sentHoursAgo = 1 } = {}) {
  const deal = await openDeal(tx);
  const { id } = await tx.loiNegotiation.create({
    data: {
      buyerUserId: deal.buyerId, conversationId: deal.conversationId, inviteId: deal.inviteId, propertyId: deal.propertyId, propertyIdentityVersion: 1,
      propertySnapshot: {}, sellerUserId: deal.sellerId,
    },
  });
  const revision = await tx.loiRevision.create({
    data: {
      calculationVersion: 1, computedSummary: { calculationVersion: 1 }, kind: "INITIAL", negotiationId: id, responseDeadline: inHours(48 - sentHoursAgo), schemaVersion: 1,
      sequence: 1, submittedAt: inHours(-sentHoursAgo), submittedByRole: "BUYER", submittedByUserId: deal.buyerId, terms: { schemaVersion: 1 },
    },
  });
  await tx.loiNegotiation.update({ data: { currentRevisionId: revision.id, currentSequence: 1, status: "AWAITING_SELLER_RESPONSE" }, where: { id } });
  return { ...deal, id };
}

/** A letter in a chat that is on hold, or was: the other way round is over. */
const letterOnHold = (held: boolean): Case => async (tx) => {
  const { id, profileId, sellerId } = await letter(tx);
  const set = (isHeld: boolean) => tx.buyerProfile.update({ data: { hiddenAt: isHeld ? new Date() : null }, where: { id: profileId } });
  await set(held);
  return { over: () => set(!held), subjectId: id, userId: sellerId };
};

const shut: Case = async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: userId } });
  return { over: () => tx.user.update({ data: { status: "ACTIVE", suspendedAt: null }, where: { id: userId } }), userId };
};

const idCheck = (status: "FAILED" | "OTHER_NAME" | "PAID"): Case => async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const seen = status === "OTHER_NAME" ? { expiresAt: inHours(24), nameOnId: "MAYA RIVERA", verifiedAt: new Date() } : {};
  const { id } = await tx.identityCheck.create({ data: { amountCents: 1_900, paidAt: new Date(), status, userId, ...seen } });
  return { over: () => tx.identityCheck.update({ data: { status: "PROCESSING" }, where: { id } }), subjectId: `${id}:1`, userId };
};
type Subscription = Partial<Parameters<Tx["sellerSubscription"]["create"]>[0]["data"]>;
const plan = (before: Subscription, after: Subscription): Case => async (tx) => {
  const [userId, id] = [await seller(tx), `sub_${randomUUID()}`];
  const active = { createdAt: new Date(), customerId: "cus", id, isLive: false, plan: "PLUS", readAt: new Date(), renews: true, status: "ACTIVE", until: inHours(24), userId } as const;
  await tx.sellerSubscription.create({ data: { ...active, ...before } as never });
  return { over: () => tx.sellerSubscription.update({ data: after as never, where: { id } }), subjectId: `${id}:1`, userId };
};

const CASES: Record<keyof typeof STILL_TRUE, Case> = {
  ACCOUNT_CLOSED: shut,
  ACCOUNT_SUSPENDED: shut,
  ADMIN_ADDED: async (tx) => {
    const userId = await person(tx, ["ADMIN"]);
    return { over: () => tx.user.update({ data: { roles: ["BUYER"] }, where: { id: userId } }), userId };
  },
  ADMIN_DAILY: async (tx) => {
    const [userId, waiting] = [await person(tx, ["ADMIN"]), await person(tx, ["SELLER"])];
    await tx.sellerAccess.upsert({ create: { reviewedAt: new Date(), status: "PENDING", userId: waiting }, update: { reviewedAt: new Date(), status: "PENDING" }, where: { userId: waiting } });
    return { over: () => tx.user.update({ data: { roles: ["BUYER"] }, where: { id: userId } }), subjectId: dayKey(new Date()), userId };
  },
  ADMIN_REPORT: async (tx) => {
    const [userId, reportId] = [await person(tx, ["ADMIN"]), await reportedPage(tx, { ...await buyer(tx), sellerId: await seller(tx) })];
    const decided = { resolution: "x", reviewedAt: new Date(), reviewedByUserId: userId, status: "DISMISSED" } as const;
    return { over: () => tx.messageReport.update({ data: decided, where: { id: reportId } }), subjectId: reportId, userId };
  },
  BADGE_EXPIRING: badge({ expiresAt: inHours(-1) }),
  BADGE_GRANTED: badge({ endedAt: new Date(), status: "REVOKED" }),
  HOME_NEEDS_PAPER: async (tx) => {
    const userId = await seller(tx);
    const id = await home(tx, userId);
    const set = (ownershipVerificationStatus: "NOT_SUBMITTED" | "PENDING") => tx.sellerProperty.update({ data: { ownershipVerificationStatus }, where: { id } });
    const { identityVersion } = await set("NOT_SUBMITTED");
    return { over: () => set("PENDING"), subjectId: `${id}:${identityVersion}`, userId };
  },
  HOME_VERIFIED: async (tx) => {
    const userId = await seller(tx);
    const id = await home(tx, userId);
    const { identityVersion } = await tx.sellerProperty.findUniqueOrThrow({ where: { id } });
    // Another address is another home, which nobody has verified yet.
    return { over: () => tx.sellerProperty.update({ data: { addressLine1: "2 Other Street" }, where: { id } }), subjectId: `${id}:${identityVersion}:decision`, userId };
  },
  ID_CHECK_FAILED: idCheck("FAILED"),
  ID_CHECK_WAITS: idCheck("PAID"),
  ID_OTHER_NAME: idCheck("OTHER_NAME"),
  INVITE_ACCEPTED: async (tx) => {
    const deal = await openDeal(tx);
    return { over: () => end(tx, deal), subjectId: deal.inviteId, userId: deal.sellerId };
  },
  INVITE_RECEIVED: async (tx) => {
    const deal = await waitingDeal(tx);
    return { over: async () => acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal)), subjectId: deal.inviteId, userId: deal.buyerId };
  },
  INVITE_REMINDER: async (tx) => {
    const deal = await waitingDeal(tx);
    return { over: () => end(tx, deal, "WITHDRAWN"), subjectId: `${deal.inviteId}:24`, userId: deal.buyerId };
  },
  LETTER_HELD: letterOnHold(true),
  LETTER_RESUMED: letterOnHold(false),
  LOI_CHECK_IN: async (tx) => {
    const { buyerId, id } = await letter(tx);
    await tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: "TERMS_ALIGNED", status: "TERMS_ALIGNED" }, where: { id } });
    return { over: () => tx.loiNegotiation.update({ data: { contractAt: new Date(), outcomeByUserId: buyerId }, where: { id } }), subjectId: `${id}:1`, userId: buyerId };
  },
  LOI_EXPIRING: async (tx) => {
    const { id, inviteId, sellerId } = await letter(tx);
    return { over: () => end(tx, { inviteId, sellerId }), subjectId: `${id}:1`, userId: sellerId };
  },
  LOI_RECEIVED: async (tx) => {
    const { id, sellerId } = await letter(tx);
    return { over: () => tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: "DECLINED", status: "DECLINED" }, where: { id } }), subjectId: `${id}:1`, userId: sellerId };
  },
  MESSAGE: async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const { seq } = await write(tx, conversationId, buyerId);
    const me = { conversationId_userId: { conversationId, userId: sellerId } };
    return { over: () => tx.conversationParticipant.update({ data: { lastReadSeq: seq }, where: me }), subjectId: conversationId, userId: sellerId };
  },
  PLAN_CHANGED: plan({}, { renews: false }),
  PLAN_ENDING: plan({ renews: false }, { renews: true }),
  PLAN_UNPAID: plan({ status: "UNPAID" }, { status: "ACTIVE" }),
  PLAN_YEARLY: plan({}, { renews: false }),
  PRICE_CHANGED: async (tx) => {
    const deal = await waitingDeal(tx);
    return { over: () => end(tx, deal, "WITHDRAWN"), subjectId: `${deal.inviteId}:2`, userId: deal.buyerId };
  },
  PROFILE_AWAY: away("ACTIVE"),
  PROFILE_HIDDEN: profile(new Date(), null),
  PROFILE_OFFLINE: async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { status: "DRAFT" });
    return { over: () => tx.buyerProfile.update({ data: { status: "ACTIVE" }, where: { id: profileId } }), subjectId: `${profileId}:1798311600000`, userId };
  },
  PROFILE_PAUSED: away("PAUSED"),
  PROFILE_RESTORED: profile(null, new Date()),
  PROFILE_UNFINISHED: async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { publishedAt: null, status: "DRAFT" });
    return { over: () => tx.buyerProfile.update({ data: { publishedAt: new Date(), status: "ACTIVE" }, where: { id: profileId } }), subjectId: profileId, userId };
  },
  SAVED_CHANGED: async (tx) => {
    const [userId, { profileId }] = [await seller(tx), await buyer(tx)];
    const key = { sellerId_buyerProfileId: { buyerProfileId: profileId, sellerId: userId } };
    await tx.sellerBuyerMark.create({ data: { buyerProfileId: profileId, savedAt: new Date(), sellerId: userId } });
    return { over: () => tx.sellerBuyerMark.update({ data: { savedAt: null }, where: key }), subjectId: `${profileId}:1798311600000`, userId };
  },
  SEARCH_ALERT: async (tx) => {
    const userId = await seller(tx);
    const { id } = await tx.savedSearch.create({ data: { name: "Pasadena", query: "area=pasadena", userId } });
    return { over: () => tx.savedSearch.update({ data: { alert: "OFF" }, where: { id } }), subjectId: `${id}:2026-12-24`, userId };
  },
  SELLER_APPROVED: access("APPROVED", "SUSPENDED"),
  SELLER_REJECTED: access("REJECTED", "APPROVED"),
  SELLER_SUSPENDED: access("SUSPENDED", "APPROVED"),
  STILL_INTERESTED: async (tx) => {
    const deal = await waitingDeal(tx);
    await end(tx, deal, "WITHDRAWN");
    return { over: () => invite(tx, deal), subjectId: deal.inviteId, userId: deal.sellerId };
  },
  TOUR_CONFIRMED: tour("CONFIRMED", (tx, id) => tx.tour.update({ data: { status: "CANCELLED" }, where: { id } })),
  TOUR_DECLINED: tour("DECLINED", (tx, _id, deal) => end(tx, deal)),
  TOUR_DONE: tour("DONE", (tx, _id, { buyerId, conversationId }) => writeAfterwards(tx, conversationId, buyerId)),
  TOUR_HELD: async (tx) => {
    const deal = await openDeal(tx);
    const seller = (status: "APPROVED" | "SUSPENDED") => tx.sellerAccess.update({ data: { status }, where: { userId: deal.sellerId } });
    await seller("SUSPENDED");
    return { over: () => seller("APPROVED"), subjectId: await addTour(tx, deal, "CONFIRMED"), userId: deal.buyerId };
  },
  TOUR_PROPOSED: tour("PROPOSED", (tx, id) => tx.tour.update({ data: { slots: [inHours(-2), inHours(-1)] }, where: { id } })),
  TOUR_REMINDER: tour("CONFIRMED", (tx, id) => tx.tour.update({ data: { startsAt: inHours(-1) }, where: { id } })),
  TOUR_WAITING: tour("PROPOSED", (tx, id, { buyerId }) => tx.tour.update({ data: { decidedAt: new Date(), decidedByUserId: buyerId, status: "DECLINED" }, where: { id } })),
};

describe("a mail that waited is only sent while it is true", () => {
  it("a badge that was corrected right away is still one", () => undone(async (tx) => {
    const { over, subjectId, userId } = await badge({ endedAt: new Date(), status: "REVOKED" })(tx);
    const { badgeType, buyerProfileId } = await tx.buyerBadge.findUniqueOrThrow({ where: { id: subjectId } });
    await over();
    await tx.buyerBadge.create({ data: { badgeType, buyerProfileId, expiresAt: inHours(48) } });
    const now = [];
    for (const kind of ["BADGE_GRANTED", "BADGE_EXPIRING"]) now.push(await isStillTrue(tx, { kind, subjectId: subjectId!, userId }));
    expect(now).toEqual([true, false]);
  }));

  it.each(Object.entries(CASES))("%s", (kind, make) => undone(async (tx) => {
    const { over, subjectId = "", userId } = await make(tx);
    expect(await isStillTrue(tx, { kind, subjectId, userId })).toBe(true);
    await over();
    expect(await isStillTrue(tx, { kind, subjectId, userId })).toBe(false);
  }));

  it("a letter: only for whoever has to answer it, this version of it, and in time", () => undone(async (tx) => {
    const { buyerId, id, sellerId } = await letter(tx);
    const waits = (userId: string, subjectId: string) => isStillTrue(tx, { kind: "LOI_RECEIVED", subjectId, userId });
    expect([await waits(sellerId, `${id}:1`), await waits(buyerId, `${id}:1`), await waits(sellerId, `${id}:2`)]).toEqual([true, false, false]);
    const late = await letter(tx, { sentHoursAgo: 49 }); // the job that expires letters has not come to it yet
    expect(await waits(late.sellerId, `${late.id}:1`)).toBe(false);
  }));

  it("a seller's access that is taken back as our mistake is on hold too, although it waits for us", () => undone(async (tx) => {
    const [avery, userId] = [await person(tx, ["ADMIN"]), await seller(tx)];
    await suspendSeller(avery, { reason: "MISTAKE", seen: (await personPage(userId, avery))!.seller!.seen, userId });
    expect(await tx.sellerAccess.findUnique({ select: { status: true }, where: { userId } })).toEqual({ status: "PENDING" });
    expect(await isStillTrue(tx, { kind: "SELLER_SUSPENDED", subjectId: "", userId })).toBe(true);
  }));

  it("an unread message: not to somebody who muted the conversation, nor about one's own words", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const waits = (userId: string) => isStillTrue(tx, { kind: "MESSAGE", subjectId: conversationId, userId });
    await tx.conversationParticipant.updateMany({ data: { lastReadSeq: 2 }, where: { conversationId } });
    await write(tx, conversationId, buyerId);
    expect([await waits(sellerId), await waits(buyerId)]).toEqual([true, false]);
    await tx.conversationParticipant.updateMany({ data: { mutedAt: new Date() }, where: { conversationId, userId: sellerId } });
    expect(await waits(sellerId)).toBe(false);
  }));

  it("after a tour: to whoever has not gone on without it, while the two still can", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const subjectId = await addTour(tx, deal, "DONE");
    const asked = async () => {
      const ask = (userId: string) => isStillTrue(tx, { kind: "TOUR_DONE", subjectId, userId });
      return [await ask(deal.buyerId), await ask(deal.sellerId)];
    };
    expect(await asked()).toEqual([true, true]);
    await writeAfterwards(tx, deal.conversationId, deal.sellerId);
    expect(await asked()).toEqual([true, false]);
    await end(tx, deal);
    expect(await asked()).toEqual([false, false]);
  }));

  it("on hold: nothing that asks for an answer nobody could give, but what was written can be read", () => undone(async (tx) => {
    const deal = await letter(tx);
    await write(tx, deal.conversationId, deal.buyerId);
    const mails = [
      ["LOI_RECEIVED", `${deal.id}:1`], ["TOUR_CONFIRMED", await addTour(tx, deal, "CONFIRMED")], ["TOUR_DONE", await addTour(tx, deal, "DONE")], ["MESSAGE", deal.conversationId],
    ];
    const sent = async () => {
      const kinds = [];
      for (const [kind, subjectId] of mails) if (await isStillTrue(tx, { kind, subjectId, userId: deal.sellerId })) kinds.push(kind);
      return kinds;
    };
    expect(await sent()).toEqual(["LOI_RECEIVED", "TOUR_CONFIRMED", "TOUR_DONE", "MESSAGE"]);
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: deal.profileId } });
    expect(await sent()).toEqual(["MESSAGE"]);
  }));

  it("an alert: to whoever may see buyers, an approved seller or an admin", () => undone(async (tx) => {
    const alertFor = async (userId: string) => {
      const { id } = await tx.savedSearch.create({ data: { name: "Pasadena", query: "area=pasadena", userId } });
      return isStillTrue(tx, { kind: "SEARCH_ALERT", subjectId: `${id}:2026-12-24`, userId });
    };
    expect([await alertFor(await seller(tx)), await alertFor(await person(tx, ["ADMIN"])), await alertFor(await person(tx, ["SELLER"]))]).toEqual([true, true, false]);
  }));

  it("what tells of something that happened stays true", () => undone(async (tx) => {
    expect(await isStillTrue(tx, { kind: "INVITE_DECLINED", subjectId: "gone", userId: randomUUID() })).toBe(true);
  }));
});

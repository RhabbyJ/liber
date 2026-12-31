// What the database guarantees by itself, whichever code asks. The rules between two people are in deals.database.test.ts.
import { Prisma, prisma } from "@liber/db";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { buyer, home, person, refusal, seller, undone, waitingDeal, write } from "./database";

async function openDeal(tx: Tx) {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  return deal;
}
const refused = async (tx: Tx, attempt: () => Promise<unknown>) => (await refusal(tx, attempt)).message;

describe("a browser", () => {
  it("reaches no table, view, function or file by itself", () => undone(async (tx) => {
    const ours = Prisma.sql`relation.relnamespace::regnamespace::text IN ('public', 'app_private', 'geography_admin') AND relation.relkind IN ('r', 'p', 'v', 'm', 'S')
      AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE objid = relation.oid AND deptype = 'e')`;
    expect(await tx.$queryRaw`
      SELECT role.name AS role, relation.oid::regclass::text AS relation FROM pg_class relation CROSS JOIN (VALUES ('anon'), ('authenticated')) AS role(name)
      WHERE ${ours} AND has_table_privilege(role.name, relation.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')`).toEqual([]);
    expect(await tx.$queryRaw`SELECT relation.oid::regclass::text AS relation FROM pg_class relation WHERE ${ours} AND relation.relkind IN ('r', 'p') AND NOT relation.relrowsecurity
      AND relation.relnamespace = 'public'::regnamespace`).toEqual([]);
    expect(await tx.$queryRaw`
      SELECT role.name AS role, space.name AS space FROM (VALUES ('anon'), ('authenticated')) AS role(name) CROSS JOIN (VALUES ('public'), ('app_private'), ('geography_admin')) AS space(name)
      WHERE has_schema_privilege(role.name, space.name, 'USAGE')`).toEqual([]);
    expect(await tx.$queryRaw`SELECT policyname FROM pg_policies WHERE schemaname IN ('public', 'storage')`).toEqual([]);
    expect(await tx.$queryRaw`SELECT id FROM storage.buckets WHERE id IN ('property-images', 'verification-documents') AND NOT public ORDER BY id`)
      .toEqual([{ id: "property-images" }, { id: "verification-documents" }]);
    expect(await tx.$queryRaw`SELECT id FROM storage.buckets WHERE public`).toEqual([]);
  }));

  it("hears its own person's hints and nobody else's", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const hints = async (userId: string) => new Map((await tx.$queryRaw<{ id: string; payload: { conversationId?: string; kind: string; seq?: number } }[]>`
      SELECT id::text, payload FROM realtime.messages WHERE topic = ${`user:${userId}`} AND event = 'hint' AND private`).map(({ id, payload }) => [id, payload]));
    const before = { buyer: await hints(buyerId), seller: await hints(sellerId) };
    const since = async (userId: string, known: Awaited<ReturnType<typeof hints>>) => [...await hints(userId)].flatMap(([id, hint]) => (known.has(id) ? [] : [hint]));

    const { invite } = await tx.conversation.findUniqueOrThrow({ select: { invite: { select: { id: true } } }, where: { id: conversationId } });
    // Opened for the first time: the seller hears of it. The second time is nobody's business.
    await tx.invite.update({ data: { viewedAt: null }, where: { id: invite.id } });
    await tx.invite.update({ data: { viewedAt: new Date() }, where: { id: invite.id } });
    await tx.invite.update({ data: { viewedAt: new Date() }, where: { id: invite.id } });
    await write(tx, conversationId, buyerId, "Something private");
    await tx.conversationParticipant.update({ data: { lastReadSeq: 3 }, where: { conversationId_userId: { conversationId, userId: sellerId } } });
    await tx.conversationParticipant.update({ data: { mutedAt: new Date() }, where: { conversationId_userId: { conversationId, userId: sellerId } } });
    await tx.notification.create({ data: { body: "Something private", href: "/messages", title: "Something private", type: "TEST", userId: buyerId } });
    const news = { buyer: await since(buyerId, before.buyer), seller: await since(sellerId, before.seller) };
    const sorted = (all: { kind: string; seq?: number }[]) => all.map(({ kind, seq }) => `${kind} ${seq ?? "-"}`).sort();
    // A new line moves the markers of both by itself, and that needs no hint besides the one about the line.
    expect(sorted(news.buyer)).toEqual(["message 3", "notification -"]);
    expect(sorted(news.seller)).toEqual(["message 3", "read -", "read 3", "seen -"]);
    expect(news.seller.every((hint) => hint.conversationId === conversationId)).toBe(true);
    // A hint says where to look and never what is there.
    expect(JSON.stringify(news)).not.toContain("private");

    const heardBy = async (userId: string, topic: string) => {
      await tx.$executeRaw`SELECT set_config('request.jwt.claims', ${JSON.stringify({ role: "authenticated", sub: userId })}, true), set_config('realtime.topic', ${topic}, true)`;
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated");
      const [{ heard }] = await tx.$queryRaw<{ heard: number }[]>`SELECT count(*)::int AS heard FROM realtime.messages WHERE topic = ${topic}`;
      await tx.$executeRawUnsafe("RESET ROLE");
      return heard;
    };
    expect(await heardBy(buyerId, `user:${buyerId}`)).toBeGreaterThan(0);
    expect(await heardBy(buyerId, `user:${sellerId}`)).toBe(0);
  }));
});

describe("an account", () => {
  const signUp = (tx: Tx, email: string, id = randomUUID()) => tx.$executeRaw`
    INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data) VALUES (${id}::uuid, ${email}, 'authenticated', 'authenticated', '{"name":"Chosen by the browser","roles":["ADMIN"]}'::jsonb)`;

  it("starts empty, whatever the browser claims, and follows its confirmed address", () => undone(async (tx) => {
    const id = randomUUID();
    await signUp(tx, `${id}@test.invalid`, id);
    const read = () => tx.user.findUniqueOrThrow({ select: { email: true, name: true, roles: true }, where: { id } });
    expect(await read()).toEqual({ email: `${id}@test.invalid`, name: "", roles: [] });
    await tx.user.update({ data: { name: "Maya Rivera" }, where: { id } });
    await tx.$executeRaw`UPDATE auth.users SET email = ${`new-${id}@test.invalid`}, raw_user_meta_data = '{"name":"Somebody else"}'::jsonb WHERE id = ${id}::uuid`;
    expect(await read()).toEqual({ email: `new-${id}@test.invalid`, name: "Maya Rivera", roles: [] });
  }));

  it("never shares an address with another one, in any spelling", () => undone(async (tx) => {
    const first = await person(tx, ["BUYER"]);
    expect(await refused(tx, () => signUp(tx, `${first.toUpperCase()}@Test.Invalid`))).toContain("LIBER_IDENTITY_RECOVERY_REQUIRED");
    expect(await refused(tx, () => signUp(tx, "  "))).toContain("LIBER_AUTH_EMAIL_REQUIRED");
    const second = await person(tx, ["BUYER"]);
    expect(await refused(tx, () => tx.$executeRaw`UPDATE auth.users SET email = ${`${first}@test.invalid`} WHERE id = ${second}::uuid`)).toMatch(/LIBER_IDENTITY_RECOVERY_REQUIRED|duplicate key/);
  }));

  it("is suspended with a date or not at all", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    expect(await refused(tx, () => tx.user.update({ data: { status: "SUSPENDED" }, where: { id } }))).toContain("User_suspension_check");
  }));
});

describe("a published buyer", () => {
  it("has a maximum budget, a home type and an open place", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const change = (data: Prisma.BuyerProfileUpdateInput) => refused(tx, () => tx.buyerProfile.update({ data, where: { id: profileId } }));
    expect(await change({ budgetMax: null })).toContain("BuyerProfile_active_complete_check");
    expect(await change({ homeTypes: [] })).toContain("BuyerProfile_active_complete_check");
    expect(await change({ budgetMin: 2_000_000 })).toContain("BuyerProfile_ranges_check");
    expect(await refused(tx, async () => {
      await tx.buyerDesiredServiceArea.deleteMany({ where: { buyerProfileId: profileId } });
      await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
    })).toContain("needs an open area");
  }));

  it("goes back to being a draft when their last open place closes, and stays one when it opens again", () => undone(async (tx) => {
    // Places nobody else is using, so this never waits for another test.
    const [first, second] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.service_areas area WHERE active AND type = 'neighborhood'
      AND NOT EXISTS (SELECT 1 FROM public.buyer_desired_service_areas WHERE service_area_id = area.id) ORDER BY slug DESC LIMIT 2`;
    const { profileId } = await buyer(tx, "Maya Rivera", {
      desiredServiceAreas: { create: [{ position: 0, serviceAreaId: first!.id }, { position: 1, serviceAreaId: second!.id }] },
    });
    const now = async () => {
      const { status } = await tx.buyerProfile.findUniqueOrThrow({ select: { status: true }, where: { id: profileId } });
      const [{ listed }] = await tx.$queryRaw<{ listed: boolean }[]>`SELECT EXISTS (SELECT 1 FROM app_private.listed_buyers WHERE profile_id = ${profileId}) AS listed`;
      return [status, listed];
    };
    const open = (id: string, active: boolean) => tx.serviceArea.update({ data: { active }, where: { id } });
    await open(first!.id, false);
    expect(await now()).toEqual(["ACTIVE", true]);
    await open(second!.id, false);
    expect(await now()).toEqual(["DRAFT", false]);
    await open(first!.id, true);
    expect(await now()).toEqual(["DRAFT", false]);
  }));

  it("loses a badge with the document behind it, and has one badge of a kind", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const document = await tx.verificationDocument.create({
      data: { buyerProfileId: profileId, documentType: "PRE_APPROVAL", reviewStatus: "APPROVED", storagePath: randomUUID(), userId }, select: { id: true },
    });
    const grant = () => tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, evidenceDocumentId: document.id, status: "ACTIVE" }, select: { id: true } });
    const { id } = await grant();
    expect(await refused(tx, grant)).toMatch(/unique/i);
    await tx.verificationDocument.update({ data: { reviewStatus: "REJECTED" }, where: { id: document.id } });
    expect(await tx.buyerBadge.findUniqueOrThrow({ select: { endedReason: true, status: true }, where: { id } }))
      .toEqual({ endedReason: "The document behind this badge is no longer approved.", status: "REVOKED" });
    await tx.verificationDocument.update({ data: { reviewStatus: "APPROVED" }, where: { id: document.id } });
    await grant();
    expect(await tx.buyerBadge.count({ where: { buyerProfileId: profileId } })).toBe(2);
  }));
});

describe("a home", () => {
  it("is verified for one account only, however its address is written", () => undone(async (tx) => {
    const [first, second] = [await seller(tx), await seller(tx, "Omar Haddad")];
    const verified = await home(tx, first, { addressLine1: "4100 East First Street", addressLine2: "Apartment 2" });
    expect(await refused(tx, () => home(tx, second, { addressLine1: "4100 e. 1st st", addressLine2: "#2" }))).toMatch(/unique/i);
    // The home next door is another one, and an archived one is in nobody's way.
    await home(tx, second, { addressLine1: "4100 East First Street", addressLine2: "Apartment 3" });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: verified } });
    await home(tx, second, { addressLine1: "4100 e. 1st st", addressLine2: "#2" });
  }));
});

describe("an invite that is over", () => {
  it("takes a buyer's second thought only after it ran out or was declined, and for 30 days", () => undone(async (tx) => {
    const interested = (id: string, days = 0) => tx.invite.update({ data: { stillInterestedAt: new Date(Date.now() + days * 86_400_000) }, where: { id } });
    const [withdrawn, declined] = [await waitingDeal(tx), await waitingDeal(tx)];
    expect(await refused(tx, () => interested(withdrawn.inviteId))).toContain("Invite_still_interested_check");
    await endDeals(tx, { actorId: withdrawn.sellerId, inviteIds: [withdrawn.inviteId], reason: "WITHDRAWN" });
    expect(await refused(tx, () => interested(withdrawn.inviteId))).toContain("Invite_still_interested_check");
    await endDeals(tx, { actorId: declined.buyerId, inviteIds: [declined.inviteId], reason: "DECLINED" });
    expect(await refused(tx, () => interested(declined.inviteId, 31))).toContain("Invite_still_interested_check");
    await interested(declined.inviteId, 29);
  }));
});

describe("a letter of intent", () => {
  type Deal = Awaited<ReturnType<typeof openDeal>>;
  const start = (tx: Tx, { buyerId, conversationId, inviteId, propertyId, sellerId }: Deal, attempt = 1) => tx.loiNegotiation.create({
    data: { attempt, buyerUserId: buyerId, conversationId, inviteId, propertyId, propertyIdentityVersion: 1, propertySnapshot: {}, sellerUserId: sellerId }, select: { id: true },
  });
  const submit = async (tx: Tx, deal: Deal, negotiationId: string, role: "BUYER" | "SELLER", sequence: number, parentRevisionId: string | null = null, hoursLeft = 48) => {
    const { id } = await tx.loiRevision.create({
      data: {
        calculationVersion: 1, computedSummary: { calculationVersion: 1 }, kind: sequence === 1 ? "INITIAL" : "COUNTER", negotiationId, parentRevisionId,
        responseDeadline: new Date(Date.now() + hoursLeft * 3_600_000), schemaVersion: 1, sequence, submittedAt: new Date(Date.now() + (hoursLeft - 48) * 3_600_000),
        submittedByRole: role, submittedByUserId: role === "BUYER" ? deal.buyerId : deal.sellerId, terms: { schemaVersion: 1 },
      },
      select: { id: true },
    });
    await tx.loiNegotiation.update({
      data: { currentRevisionId: id, currentSequence: sequence, status: role === "BUYER" ? "AWAITING_SELLER_RESPONSE" : "AWAITING_BUYER_RESPONSE" }, where: { id: negotiationId },
    });
    // What the database otherwise checks when the transaction ends.
    await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
    return id;
  };

  it("needs an open deal, is alone in it, and may be tried again once it is closed", () => undone(async (tx) => {
    const waiting = await waitingDeal(tx);
    expect(await refused(tx, () => start(tx, waiting))).toContain("not an open deal");
    const deal = await openDeal(tx);
    const { id } = await start(tx, deal);
    expect(await refused(tx, () => start(tx, deal, 2))).toMatch(/unique/i);
    await tx.$executeRaw`SELECT app_private.close_letters(${deal.conversationId}::uuid, 'ADMIN_RESTRICTED')`;
    expect(await tx.loiNegotiation.findUniqueOrThrow({ select: { closedReason: true, status: true }, where: { id } })).toEqual({ closedReason: "ADMIN_RESTRICTED", status: "READ_ONLY" });
    await start(tx, deal, 2);
    expect(await refused(tx, () => tx.loiNegotiation.update({ data: { attempt: 9 }, where: { id } }))).toContain("bindings are immutable");
  }));

  it("begins with the buyer, goes back and forth, and nothing sent ever changes", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { id } = await start(tx, deal);
    expect(await refused(tx, () => submit(tx, deal, id, "SELLER", 1))).toContain("LoiRevision_sequence_kind_check");
    const first = await submit(tx, deal, id, "BUYER", 1);
    expect(await refused(tx, () => submit(tx, deal, id, "BUYER", 2, first))).toContain("alternate authors");
    await submit(tx, deal, id, "SELLER", 2, first);
    expect(await refused(tx, () => tx.loiRevision.update({ data: { terms: { price: 1, schemaVersion: 1 } }, where: { id: first } }))).toContain("immutable");
    const { id: event } = await tx.loiEvent.create({ data: { clientActionId: randomUUID(), negotiationId: id, type: "FROZEN", ...await currentOf(tx, id) }, select: { id: true } });
    expect(await refused(tx, () => tx.loiEvent.delete({ where: { id: event } }))).toContain("immutable");
  }));

  it("is agreed on only in time, and stays as it ended", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { id } = await start(tx, deal);
    await submit(tx, deal, id, "BUYER", 1, null, -1);
    const close = (status: "DECLINED" | "TERMS_ALIGNED") => tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: status, status }, where: { id } });
    expect(await refused(tx, () => close("TERMS_ALIGNED"))).toContain("time to agree");
    await close("DECLINED");
    expect(await refused(tx, () => close("TERMS_ALIGNED"))).toContain("stays as it ended");
    expect(await refused(tx, () => tx.loiNegotiation.update({ data: { closedAt: null, closedReason: null, status: "AWAITING_SELLER_RESPONSE" }, where: { id } }))).toContain("stays as it ended");
  }));

  it("closes with its deal", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { id } = await start(tx, deal);
    await endDeals(tx, { actorId: deal.sellerId, inviteIds: [deal.inviteId], reason: "CLOSED_BY_SELLER" });
    expect(await tx.loiNegotiation.findUniqueOrThrow({ select: { closedReason: true, events: { select: { type: true } }, status: true }, where: { id } }))
      .toEqual({ closedReason: "INVITE_NO_LONGER_ELIGIBLE", events: [{ type: "FROZEN" }], status: "READ_ONLY" });
  }));

  const currentOf = async (tx: Tx, id: string) => ({ revisionId: (await tx.loiNegotiation.findUniqueOrThrow({ select: { currentRevisionId: true }, where: { id } })).currentRevisionId });
});

describe("a reported message", () => {
  it("is kept with what was said around it, and only an active admin decides", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const at = (minutes: number, body: string, senderUserId = sellerId) => tx.message.create({
      data: { body, clientMessageId: randomUUID(), conversationId, createdAt: new Date(Date.now() + minutes * 60_000), kind: "FREE_TEXT", senderUserId }, select: { id: true },
    });
    await at(60, "An hour before");
    for (let index = 0; index < 8; index += 1) await at(100 + index, `Line ${index}`, index % 2 ? sellerId : buyerId);
    const { id: messageId } = await at(108, "Pay me outside of LiberDoor");
    const report = (reporterUserId: string) => tx.$queryRaw<{ id: string }[]>`
      INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "conversationId", "messageId", category, "evidenceBodySnapshot", "evidenceContext", "updatedAt")
      VALUES (${reporterUserId}::uuid, ${reporterUserId}::uuid, ${conversationId}::uuid, ${messageId}::uuid, 'FRAUD_OR_SCAM', 'made up', '{}', now()) RETURNING id`;
    expect(await refused(tx, () => report(sellerId))).toContain("unavailable");
    expect(await refused(tx, async () => report(await person(tx, ["BUYER"])))).toContain("unavailable");
    const [{ id }] = await report(buyerId);
    const read = () => tx.messageReport.findUniqueOrThrow({ select: { evidenceBodySnapshot: true, evidenceContext: true, reportedUserId: true, status: true }, where: { id } });
    const kept = await read();
    expect(kept).toMatchObject({ evidenceBodySnapshot: "Pay me outside of LiberDoor", reportedUserId: sellerId, status: "OPEN" });
    const around = (kept.evidenceContext as { surroundingMessages: { body: string }[] }).surroundingMessages.map(({ body }) => body);
    expect(around).toHaveLength(7);
    expect(around).not.toContain("An hour before");
    // The invite, the hour before and two more are not shown, and the reviewer hears that there are some.
    expect(kept.evidenceContext).toMatchObject({ earlierMessages: 4 });

    await tx.message.update({ data: { moderationStatus: "REDACTED" }, where: { id: messageId } });
    expect(await read()).toEqual(kept);
    const decide = (reviewedByUserId: string) => tx.messageReport.update({ data: { reviewedAt: new Date(), reviewedByUserId, status: "IN_REVIEW" }, where: { id } });
    expect(await refused(tx, () => decide(buyerId))).toContain("Only an active admin");
    await decide(await person(tx, ["ADMIN"]));
  }));
});

describe("a limit", () => {
  it("counts right when everything arrives at once", async () => {
    const key = randomBytes(32).toString("hex");
    try {
      const answers = await Promise.all(Array.from({ length: 12 }, () => prisma.$queryRaw<{ allowed: boolean }[]>`SELECT allowed FROM app_private.consume_rate_limit('test', ${key}, 5, 60)`));
      expect(answers.filter(([{ allowed }]) => allowed)).toHaveLength(5);
    } finally {
      await prisma.$executeRaw`DELETE FROM app_private.rate_limit_buckets WHERE namespace = 'test' AND key_hash = ${key}`;
    }
  });
});

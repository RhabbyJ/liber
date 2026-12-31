import { prisma, Prisma } from "@liber/db";
import { describe, expect, it } from "vitest";
import { numbers } from "../admin/numbers";
import { waitingCounts } from "../admin/waiting";
import type { Tx } from "../core/db";
import { homeTalks } from "../homes/talks";
import { inviteList } from "../invites/lists";
import { sentInvites } from "../invites/sent";
import { letterCounts } from "../loi/letters";
import { chatPage } from "../messaging/chats";
import { readActivity, readNotificationPage } from "../notifications";
import { sessionUser } from "../test/database";
import { scope } from "../test/transaction";
import { myTours } from "../tours/list";
import { JOBS } from "./list";

const [BUYERS, SELLERS, HOMES, DEALS, LINES] = [10_000, 2_000, 20_000, 30_000, 8];
/** Those that only ask the database. The others wait for Supabase or the mail service, which are not measured here. */
const QUIET_JOBS = [
  "Add missing seller requests", "Close past tours", "End badges", "Expire invites", "Expire letters of intent", "Pause buyers who are away", "Remind buyers of badges", "Remind buyers of invites",
  "Remind buyers to publish", "Remind of tours", "Remind people of letters", "Remind people to answer", "Remind people to pick a tour time", "Tell buyers of new prices",
  "Tell buyers their places are closed", "Tell buyers what helps", "Tell people of holds",
];

/**
 * Whether the jobs, the numbers for admins and the lists of the busiest people stay quick with 30,000 deals: a wrong plan
 * takes twenty seconds there and is not seen with a few. Like the search over 25,000 buyers it only runs when asked for:
 * SEARCH_SPEED=1 npm run test:database -- speed. The slowest case took 0.9 seconds on the computer it was written on; each
 * may take four, which a small machine in the cloud keeps.
 */
describe.skipIf(process.env.SEARCH_SPEED !== "1")("with 30,000 deals", () => {
  it("every job and the longest lists answer quickly", async () => {
    const undo = new Error("Undone on purpose.");
    await prisma.$transaction((tx) => scope.run({ later: [], savepoints: 0, tx }, async () => {
      await fill(tx);
      const [seller, buyer] = [(await sessionUser(tx, id("seller", 1)))!, (await sessionUser(tx, id("buyer", 1)))!];
      const cases: Record<string, () => Promise<unknown>> = {
        "the numbers for admins": numbers,
        "what waits for admins": () => waitingCounts(),
        "a seller's 1,500 invites": () => sentInvites(seller, { steps: 1 }),
        "a seller's talks by home": () => homeTalks(seller.id),
        "a seller's 1,500 chats": () => chatPage(seller.id, { tab: "all" }),
        "a seller's unread chats": () => chatPage(seller.id, { tab: "unread" }),
        "a word in a seller's chats": () => chatPage(seller.id, { q: "garden", tab: "all" }),
        "a seller's counts in the menu": () => readActivity(seller),
        "a seller's letters": () => letterCounts(seller.id),
        "a seller's tours": () => myTours(seller.id),
        "a buyer's invites": () => inviteList(buyer.id, "BUYER", { steps: 1 }),
        "a buyer's chats": () => chatPage(buyer.id, { tab: "all" }),
        "a buyer's notifications": () => readNotificationPage(buyer),
      };
      for (const name of QUIET_JOBS) {
        const job = JOBS.find((one) => one.name === name);
        if (!job) throw new Error(`There is no job "${name}".`);
        cases[`job: ${name}`] = () => job.run({ deadline: Date.now() + 5_000, now: new Date() });
      }
      const times: [name: string, time: number][] = [];
      for (const [name, run] of Object.entries(cases)) {
        const start = performance.now();
        await run();
        times.push([name, Math.round(performance.now() - start)]);
      }
      process.stdout.write(`${times.map(([name, time]) => `${name}: ${time} ms`).join("\n")}\n`);
      expect(times.filter(([, time]) => time > 4_000).map(([name, time]) => `${name}: ${time} ms`)).toEqual([]);
      throw undo;
    }), { maxWait: 20_000, timeout: 170_000 }).catch((error: unknown) => { if (error !== undo) throw error; });
  }, 180_000);
});

const KINDS = { buyer: 1, chat: 3, letter: 4, seller: 2, version: 5 };
/** One id for each number, the same here and in the statements below. */
const id = (kind: keyof typeof KINDS, n: number) => `4${KINDS[kind]}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/**
 * One seller has 1,500 deals for one home and one buyer has 60. The others are spread over everybody: six of ten are open, three have
 * ended and one waits. A few of each kind are due for a reminder or have run out.
 */
async function fill(tx: Tx) {
  const { raw, sql } = Prisma;
  const uuid = (kind: keyof typeof KINDS, n: Prisma.Sql) => sql`('4' || ${raw(String(KINDS[kind]))} || '000000-0000-4000-8000-' || lpad((${n})::text, 12, '0'))::uuid`;
  const [n, seller, buyer] = [raw("n"), raw("seller"), raw("buyer")];
  const upTo = (count: number) => sql`generate_series(1, ${raw(String(count))}) n`;
  for (const statement of [
    // Triggers would check one row at a time what these statements cannot get wrong.
    sql`SET LOCAL session_replication_role = replica`,
    sql`INSERT INTO public."User" (id, email, name, roles, "updatedAt", "lastActiveAt")
      SELECT ${uuid("buyer", n)}, 'size-buyer-' || n || '@test.invalid', 'Sam Size', ARRAY['BUYER']::public."UserRole"[], now(), now() - (n % 20) * interval '1 day' FROM ${upTo(BUYERS)}
      UNION ALL SELECT ${uuid("seller", n)}, 'size-seller-' || n || '@test.invalid', 'Sol Size', ARRAY['SELLER']::public."UserRole"[], now(), now() FROM ${upTo(SELLERS)}`,
    sql`INSERT INTO public."BuyerProfile" (id, "userId", status, "budgetMax", "homeTypes", "publishedAt", "criteriaChangedAt", "lastRefreshedAt", "updatedAt")
      SELECT 'size' || n, ${uuid("buyer", n)}, 'ACTIVE', 1200000, ARRAY['HOME']::public."PropertySubtype"[], now() - n * interval '3 minutes', now(), now(), now() FROM ${upTo(BUYERS)}`,
    sql`INSERT INTO public.buyer_desired_service_areas (buyer_profile_id, service_area_id, position) SELECT 'size' || n, area.id, 0 FROM ${upTo(BUYERS)}, public.service_areas area WHERE area.slug = 'pasadena'`,
    sql`INSERT INTO public."SellerAccess" (id, "userId", status, "updatedAt") SELECT 'size' || n, ${uuid("seller", n)}, 'APPROVED', now() FROM ${upTo(SELLERS)}`,
    sql`INSERT INTO public."SellerProperty" (id, "ownerUserId", "addressLine1", city, state, zip, "propertyType", price, "addressFingerprint", "ownershipVerificationStatus", "updatedAt",
        "attestationVersion", "authorityAttestedAt", "authorityAttestedByUserId", "authorityAttestedIdentityVersion")
      SELECT 'size' || n, owner.id, n || ' Size Street', 'Pasadena', 'CA', '91104', 'HOME', 900000 + n, n || ' SIZE ST|91104', 'APPROVED', now() - interval '3 days', 'test', now(), owner.id, 1
      FROM ${upTo(HOMES)}, LATERAL (SELECT ${uuid("seller", sql`1 + (n - 1) % ${raw(String(SELLERS))}`)} AS id) owner`,
    sql`CREATE TEMP TABLE size_deals ON COMMIT DROP AS
      SELECT n, home, 1 + (home - 1) % ${raw(String(SELLERS))} AS seller, buyer, state, CASE WHEN state = 'WAITING' THEN now() - interval '1 hour' ELSE now() - (3 + (n * 37) % 3000) * interval '1 hour' END AS at,
        CASE WHEN state <> 'WAITING' THEN NULL WHEN n < 60 THEN now() - interval '1 minute' WHEN n < 120 THEN now() + interval '5 hours' ELSE now() + interval '47 hours' END AS waits_until
      FROM (SELECT DISTINCT ON (home, buyer) n, home, buyer, state FROM (
        SELECT n, CASE WHEN n <= 1500 THEN 1 ELSE 1 + (n::bigint * 7919) % ${raw(String(HOMES))} END AS home, CASE WHEN n BETWEEN 1501 AND 1560 THEN 1 ELSE 1 + (n::bigint * 104729) % ${raw(String(BUYERS))} END AS buyer,
          (ARRAY['OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'ENDED', 'ENDED', 'ENDED', 'WAITING'])[1 + n % 10] AS state FROM ${upTo(DEALS)}
      ) spread ORDER BY home, buyer, n) once`,
    sql`INSERT INTO public."Invite" (id, "sellerId", "buyerProfileId", "propertyId", message, "sentAt", "expiresAt", "updatedAt", "propertyIdentityVersion", "acceptedAt", "endedAt", "endReason")
      SELECT 'size' || n, ${uuid("seller", seller)}, 'size' || buyer, 'size' || home, 'Would you like to see it?', at, coalesce(waits_until, at + interval '48 hours'), at, 1, CASE WHEN state <> 'WAITING' THEN at + interval '1 hour' END,
        CASE WHEN state = 'ENDED' THEN at + interval '2 hours' END, (CASE WHEN state = 'ENDED' THEN 'CLOSED_BY_SELLER' END)::public."InviteEndReason" FROM size_deals`,
    sql`INSERT INTO public."Conversation" (id, "inviteId", "propertySnapshot", "lastMessageAt", "lastSeq")
      SELECT ${uuid("chat", n)}, 'size' || n, jsonb_build_object('addressLine1', home || ' Size Street', 'city', 'Pasadena', 'price', 900000 + home, 'propertyType', 'HOME'), at + interval '2 hours', CASE WHEN state = 'WAITING' THEN 1 ELSE ${raw(String(LINES))} END FROM size_deals`,
    sql`INSERT INTO public."ConversationParticipant" ("conversationId", "userId", role, "lastReadSeq", "newsSeq")
      SELECT ${uuid("chat", n)}, ${uuid("seller", seller)}, 'SELLER'::public."ConversationParticipantRole", 1, CASE WHEN n % 3 = 0 THEN 4 ELSE 0 END FROM size_deals
      UNION ALL SELECT ${uuid("chat", n)}, ${uuid("buyer", buyer)}, 'BUYER', 0, CASE WHEN state = 'WAITING' OR n % 4 = 0 THEN 1 ELSE 0 END FROM size_deals`,
    sql`INSERT INTO public."Message" ("conversationId", "senderUserId", kind, body, "clientMessageId", "createdAt", seq, event, "actorUserId")
      SELECT ${uuid("chat", n)}, CASE WHEN line = 2 THEN NULL WHEN line % 2 = 0 THEN ${uuid("buyer", buyer)} ELSE ${uuid("seller", seller)} END,
        (CASE line WHEN 1 THEN 'INVITE' WHEN 2 THEN 'SYSTEM' ELSE 'FREE_TEXT' END)::public."MessageKind", CASE WHEN n % 50 = 0 THEN 'Is there a garden behind the house?' ELSE 'Thank you, that sounds good.' END,
        gen_random_uuid(), at + line * interval '10 minutes', line, (CASE WHEN line = 2 THEN 'INVITE_ACCEPTED' END)::public."MessageEvent", CASE WHEN line = 2 THEN ${uuid("buyer", buyer)} END
      FROM size_deals, generate_series(1, ${raw(String(LINES))}) line WHERE line = 1 OR state <> 'WAITING'`,
    sql`INSERT INTO public."Tour" ("conversationId", "proposedByUserId", status, slots, "startsAt", "durationMinutes", "clientActionId", "decidedAt", "updatedAt", "createdAt")
      SELECT ${uuid("chat", n)}, ${uuid("seller", seller)}, (CASE WHEN n % 5 = 0 THEN 'CONFIRMED' ELSE 'DONE' END)::public."TourStatus", ARRAY[starts], starts, 60, gen_random_uuid(), at, at, at
      FROM size_deals, LATERAL (SELECT CASE WHEN n % 5 > 0 THEN now() - interval '9 days' WHEN n < 300 THEN now() - interval '3 hours' ELSE now() + (n % 9000) * interval '1 hour' END AS starts) time WHERE state = 'OPEN' AND n % 3 = 0`,
    sql`INSERT INTO public."LoiRevision" (id, "negotiationId", sequence, kind, "submittedByUserId", "submittedByRole", "schemaVersion", "calculationVersion", terms, "computedSummary", "submittedAt", "responseDeadline")
      SELECT ${uuid("version", n)}, ${uuid("letter", n)}, 1, 'INITIAL', ${uuid("buyer", buyer)}, 'BUYER', 1, 8, jsonb_build_object('schemaVersion', 1, 'text', repeat('x', 1500)), jsonb_build_object('calculationVersion', 8), sent, sent + interval '48 hours'
      FROM size_deals, LATERAL (SELECT now() - (CASE WHEN n < 200 THEN 49 WHEN n < 400 THEN 30 ELSE 1 END) * interval '1 hour' AS sent) time WHERE state = 'OPEN' AND n % 4 = 0`,
    sql`INSERT INTO public."LoiNegotiation" (id, "inviteId", "conversationId", "buyerUserId", "sellerUserId", "propertyId", "propertyIdentityVersion", "propertySnapshot", status, "closedAt", "closedReason", "currentSequence", "currentRevisionId", "updatedAt", "createdAt")
      SELECT ${uuid("letter", n)}, 'size' || n, ${uuid("chat", n)}, ${uuid("buyer", buyer)}, ${uuid("seller", seller)}, 'size' || home, 1, '{}', (CASE WHEN n % 20 = 0 THEN 'AWAITING_SELLER_RESPONSE' ELSE 'DECLINED' END)::public."LoiNegotiationStatus",
        CASE WHEN n % 20 > 0 THEN now() END, (CASE WHEN n % 20 > 0 THEN 'DECLINED' END)::public."LoiClosedReason", 1, ${uuid("version", n)}, at, at FROM size_deals WHERE state = 'OPEN' AND n % 4 = 0`,
    sql`INSERT INTO public."Notification" (id, "userId", type, title, body, href, "createdAt", "readAt")
      SELECT 'size' || n, ${uuid("buyer", sql`1 + CASE WHEN n <= 500 THEN 0 ELSE n % ${raw(String(BUYERS))} END`)}, 'INVITE_RECEIVED', 'Something happened', '', '/messages', now() - n * interval '1 minute', CASE WHEN n % 3 > 0 THEN now() END FROM ${upTo(30_000)}`,
    // Nearly everybody has heard already that a message waits for them, and what helps to be invited.
    sql`INSERT INTO public."Notification" (id, "userId", type, title, body, "eventKey", about, "createdAt", "readAt")
      SELECT 'silent' || n, ${uuid("seller", seller)}, 'DEAL_SILENT', 'Something happened', '', 'DEAL_SILENT:' || ${uuid("chat", n)} || ':7', ${uuid("chat", n)}::text, now(), now() FROM size_deals WHERE state = 'OPEN' AND n > 300
      UNION ALL SELECT 'quiet' || n, ${uuid("buyer", n)}, 'PROFILE_QUIET', 'Something happened', '', 'PROFILE_QUIET:size' || n, 'size' || n, now(), now() FROM ${upTo(BUYERS)} WHERE n % 200 > 0`,
    sql`SET LOCAL session_replication_role = origin`,
    ...["User", "BuyerProfile", "SellerAccess", "SellerProperty", "Invite", "Conversation", "ConversationParticipant", "Message", "Tour", "LoiNegotiation", "LoiRevision", "Notification"].map((table) => sql`ANALYZE public.${raw(`"${table}"`)}`),
  ]) await tx.$executeRaw(statement);
}

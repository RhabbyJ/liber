import { Prisma, type prisma } from "@liber/db";
import { dayKey } from "../../lib/format";
import { waitingFor } from "../admin/waiting";
import type { MailKind } from "./catalogue";
import { stillFollows } from "./saved-buyers";

type Reader = Pick<typeof prisma, "$queryRaw">;
type Check = (client: Reader, mail: { subjectId: string; userId: string }) => Promise<boolean>;

/** True while the query finds something. A subject is an id, sometimes with a number behind it: "<id>:24". */
const found = (query: (about: { id: string; number: number; userId: string }) => Prisma.Sql): Check => async (client, { subjectId, userId }) => {
  const [id, number] = subjectId.split(":");
  const [{ yes }] = await client.$queryRaw<{ yes: boolean }[]>`SELECT EXISTS (${query({ id, number: Number(number), userId })}) AS yes`;
  return yes;
};

const deal = (...phases: ("OPEN" | "WAITING")[]) => found(({ id }) => Prisma.sql`
  SELECT 1 FROM app_private.deals WHERE invite_id = ${id} AND phase = ANY (${phases}) AND hold IS NULL`);

/** A proposal is worth a mail while one of its times is still ahead, a confirmed tour until it begins. On hold nobody can answer or rely on it. */
const tour = (status: "CONFIRMED" | "DECLINED" | "PROPOSED", held = false) => found(({ id }) => Prisma.sql`
  SELECT 1 FROM public."Tour" tour
  JOIN app_private.deals deal ON deal.conversation_id = tour."conversationId" AND deal.phase = 'OPEN' AND (deal.hold IS NOT NULL) = ${held}
  WHERE tour.id = ${id}::uuid AND tour.status::text = ${status}
    AND (tour.status = 'DECLINED' OR coalesce(tour."startsAt", (SELECT max(slot) FROM unnest(tour.slots) slot)) > now())`);

/** While a letter somebody could answer is open, in a chat that is on hold or not. */
const letterOpen = (held: boolean) => found(({ id }) => Prisma.sql`
  SELECT 1 FROM public."LoiNegotiation" letter
  JOIN app_private.deals deal ON deal.conversation_id = letter."conversationId" AND deal.phase = 'OPEN' AND (deal.hold IS NOT NULL) = ${held}
  JOIN public."LoiRevision" latest ON latest.id = letter."currentRevisionId" AND latest."responseDeadline" > timezone('utc', now())
  WHERE letter.id = ${id}::uuid AND letter."closedAt" IS NULL`);

/** While this version of the letter waits for this person's answer. The status alone is late: a job sets it when the time is over. */
const letterWaitsForMe = found(({ id, number, userId }) => Prisma.sql`
  SELECT 1 FROM public."LoiNegotiation" letter
  JOIN app_private.deals deal ON deal.conversation_id = letter."conversationId" AND deal.phase = 'OPEN' AND deal.hold IS NULL
  JOIN public."LoiRevision" latest ON latest.id = letter."currentRevisionId" AND latest."responseDeadline" > timezone('utc', now())
  WHERE letter.id = ${id}::uuid AND letter."currentSequence" = ${number}::integer
    AND ((letter.status = 'AWAITING_SELLER_RESPONSE' AND letter."sellerUserId" = ${userId}::uuid)
      OR (letter.status = 'AWAITING_BUYER_RESPONSE' AND letter."buyerUserId" = ${userId}::uuid))`);

const badge = found(({ id }) => Prisma.sql`
  SELECT 1 FROM public."BuyerBadge" WHERE id = ${id} AND status = 'ACTIVE' AND coalesce("expiresAt" > timezone('utc', now()), true)`);

/** An admin who corrects a badge ends it and makes a new one, without telling the buyer again: what was said of the first is true of the second. */
const badgeOfItsKind = found(({ id }) => Prisma.sql`
  SELECT 1 FROM public."BuyerBadge" granted JOIN public."BuyerBadge" valid ON valid."buyerProfileId" = granted."buyerProfileId" AND valid."badgeType" = granted."badgeType"
  WHERE granted.id = ${id} AND valid.status = 'ACTIVE' AND coalesce(valid."expiresAt" > timezone('utc', now()), true)`);

const idCheck = (status: "FAILED" | "OTHER_NAME" | "PAID") => found(({ id }) => Prisma.sql`SELECT 1 FROM public."IdentityCheck" WHERE id = ${id} AND status::text = ${status}`);

const access = (status: "APPROVED" | "REJECTED" | "SUSPENDED") => found(({ userId }) => Prisma.sql`
  SELECT 1 FROM public."SellerAccess" WHERE "userId" = ${userId}::uuid AND status::text = ${status}`);

const profileIsHidden = (hidden: boolean) => found(({ userId }) => Prisma.sql`
  SELECT 1 FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid AND ("hiddenAt" IS NOT NULL) = ${hidden}`);

/** Somebody who has been here since does not have to be asked, or told to come back. */
const profileIs = (status: "ACTIVE" | "DRAFT" | "PAUSED", away = false) => found(({ userId }) => Prisma.sql`
  SELECT 1 FROM public."BuyerProfile" profile JOIN public."User" buyer ON buyer.id = profile."userId"
  WHERE profile."userId" = ${userId}::uuid AND profile.status::text = ${status} AND profile."hiddenAt" IS NULL
    AND (NOT ${away} OR greatest(profile."lastRefreshedAt", buyer."lastActiveAt") < timezone('utc', now()) - interval '30 days')`);

/** Kinds that can stop being true between being queued and being sent, which may take two days when mail is down. */
export const STILL_TRUE = {
  ACCOUNT_SUSPENDED: found(({ userId }) => Prisma.sql`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid AND status = 'SUSPENDED'`),
  ACCOUNT_CLOSED: found(({ userId }) => Prisma.sql`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid AND status = 'SUSPENDED'`),
  ADMIN_ADDED: found(({ userId }) => Prisma.sql`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid AND 'ADMIN' = ANY (roles)`),
  // On its own day: the next morning has a mail of its own.
  ADMIN_DAILY: found(({ id, userId }) => Prisma.sql`
    SELECT 1 FROM public."User" WHERE id = ${userId}::uuid AND 'ADMIN' = ANY (roles) AND ${waitingFor(userId)} > 0 AND ${id} = ${dayKey(new Date())}`),
  // Until somebody has decided about it.
  ADMIN_REPORT: found(({ id, userId }) => Prisma.sql`
    SELECT 1 FROM public."MessageReport" report JOIN public."User" admin ON admin.id = ${userId}::uuid AND 'ADMIN' = ANY (admin.roles)
    WHERE report.id = ${id}::uuid AND report.status IN ('OPEN', 'IN_REVIEW')`),
  BADGE_EXPIRING: badge,
  BADGE_GRANTED: badgeOfItsKind,
  HOME_VERIFIED: found(({ id, number }) => Prisma.sql`SELECT 1 FROM app_private.ready_homes WHERE property_id = ${id} AND version = ${number}::integer`),
  HOME_NEEDS_PAPER: found(({ id, number }) => Prisma.sql`
    SELECT 1 FROM public."SellerProperty" WHERE id = ${id} AND "identityVersion" = ${number}::integer AND "archivedAt" IS NULL AND "ownershipVerificationStatus" = 'NOT_SUBMITTED'`),
  ID_CHECK_FAILED: idCheck("FAILED"),
  ID_CHECK_WAITS: idCheck("PAID"),
  ID_OTHER_NAME: idCheck("OTHER_NAME"),
  INVITE_ACCEPTED: deal("OPEN"),
  INVITE_RECEIVED: deal("WAITING"),
  INVITE_REMINDER: deal("WAITING"),
  LETTER_HELD: letterOpen(true),
  LETTER_RESUMED: letterOpen(false),
  // While nobody has said it. The first two rounds ask about the contract, the others about the closing.
  LOI_CHECK_IN: found(({ id, number }) => Prisma.sql`
    SELECT 1 FROM public."LoiNegotiation" letter
    JOIN app_private.deals deal ON deal.conversation_id = letter."conversationId" AND deal.phase = 'OPEN' AND deal.hold IS NULL
    WHERE letter.id = ${id}::uuid AND letter."saleClosedAt" IS NULL AND letter."fellThroughAt" IS NULL AND (letter."contractAt" IS NULL) = (${number}::integer <= 2)`),
  LOI_EXPIRING: letterWaitsForMe,
  LOI_RECEIVED: letterWaitsForMe,
  MESSAGE: found(({ id, userId }) => Prisma.sql`
    SELECT 1 FROM public."ConversationParticipant" me
    JOIN app_private.deals deal ON deal.conversation_id = me."conversationId" AND deal.phase <> 'ENDED'
    JOIN public."Message" line ON line."conversationId" = me."conversationId" AND line.seq > me."lastReadSeq" AND line."senderUserId" <> me."userId"
    WHERE me."conversationId" = ${id}::uuid AND me."userId" = ${userId}::uuid AND me."mutedAt" IS NULL`),
  PLAN_CHANGED: found(({ id }) => Prisma.sql`SELECT 1 FROM public."SellerSubscription" WHERE id = ${id} AND status = 'ACTIVE' AND renews`),
  PLAN_ENDING: found(({ id }) => Prisma.sql`SELECT 1 FROM public."SellerSubscription" WHERE id = ${id} AND status = 'ACTIVE' AND NOT renews`),
  PLAN_UNPAID: found(({ id }) => Prisma.sql`SELECT 1 FROM public."SellerSubscription" WHERE id = ${id} AND status = 'UNPAID'`),
  PLAN_YEARLY: found(({ id }) => Prisma.sql`SELECT 1 FROM public."SellerSubscription" WHERE id = ${id} AND status = 'ACTIVE' AND renews`),
  PRICE_CHANGED: deal("OPEN", "WAITING"),
  PROFILE_AWAY: profileIs("ACTIVE", true),
  PROFILE_HIDDEN: profileIsHidden(true),
  PROFILE_OFFLINE: profileIs("DRAFT"),
  PROFILE_PAUSED: profileIs("PAUSED", true),
  PROFILE_RESTORED: profileIsHidden(false),
  PROFILE_UNFINISHED: profileIs("DRAFT"),
  SAVED_CHANGED: found(({ id, userId }) => Prisma.sql`
    SELECT 1 FROM public."SellerBuyerMark" mark JOIN public."User" person ON person.id = mark."sellerId"
    WHERE mark."sellerId" = ${userId}::uuid AND mark."buyerProfileId" = ${id} AND ${stillFollows}`),
  // Only approved sellers and admins see buyers at all.
  SEARCH_ALERT: found(({ id }) => Prisma.sql`
    SELECT 1 FROM public."SavedSearch" search JOIN public."User" person ON person.id = search."userId"
    WHERE search.id = ${id}::uuid AND search.alert <> 'OFF'
      AND ('ADMIN' = ANY (person.roles) OR EXISTS (SELECT 1 FROM app_private.active_sellers seller WHERE seller.user_id = person.id))`),
  SELLER_APPROVED: access("APPROVED"),
  SELLER_REJECTED: access("REJECTED"),
  // Taken back by mistake, it waits for a decision again.
  SELLER_SUSPENDED: found(({ userId }) => Prisma.sql`
    SELECT 1 FROM public."SellerAccess" WHERE "userId" = ${userId}::uuid AND (status = 'SUSPENDED' OR (status = 'PENDING' AND "reviewedAt" IS NOT NULL))`),
  // Until the seller has invited them again, or no longer can.
  STILL_INTERESTED: found(({ id }) => Prisma.sql`
    SELECT 1 FROM public."Invite" WHERE id = ${id} AND app_private.invite_refusal("sellerId", "buyerProfileId", "propertyId") IS NULL`),
  TOUR_CONFIRMED: tour("CONFIRMED"),
  TOUR_DECLINED: tour("DECLINED"),
  // Whoever has written, proposed or sent anything since the tour has gone on without being asked.
  TOUR_DONE: found(({ id, userId }) => Prisma.sql`
    SELECT 1 FROM public."Tour" tour
    JOIN app_private.deals deal ON deal.conversation_id = tour."conversationId" AND deal.phase = 'OPEN' AND deal.hold IS NULL
    WHERE tour.id = ${id}::uuid AND tour.status = 'DONE' AND NOT EXISTS (
      SELECT 1 FROM public."Message" line
      WHERE line."conversationId" = tour."conversationId" AND coalesce(line."senderUserId", line."actorUserId") = ${userId}::uuid
        AND line."createdAt" > timezone('utc', tour."startsAt" + make_interval(mins => tour."durationMinutes")))`),
  TOUR_HELD: tour("CONFIRMED", true),
  TOUR_PROPOSED: tour("PROPOSED"),
  TOUR_REMINDER: tour("CONFIRMED"),
  TOUR_WAITING: tour("PROPOSED"),
} satisfies Partial<Record<MailKind, Check>>;

/** Whether what a mail says is (still) so. Kinds without a check tell of something that happened, and stay true. */
export async function isStillTrue(client: Reader, { kind, subjectId, userId }: { kind: string; subjectId: string; userId: string }) {
  return !Object.hasOwn(STILL_TRUE, kind) || STILL_TRUE[kind as keyof typeof STILL_TRUE](client, { subjectId, userId });
}

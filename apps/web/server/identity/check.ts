import { prisma, type Prisma } from "@liber/db";
import { fullName } from "../account/input";
import { isOnPapers } from "../account/me";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { AppError, conflict, invalid, notFound, unavailable } from "../core/errors";
import { reportError } from "../core/report";
import { isNamed } from "../homes/records-answer";
import { eachDue } from "../jobs/job";
import { notify, queueMail } from "../notify/notify";
import { includesCheck, whoPaid } from "../plans/plans";
import { verifyHomesOf } from "../verification/by-records";
import { configuredSiteOrigin } from "../site-origin";
import { forgetFormer } from "./forget";
import { checkPrice, priceAtStripe, priceInCents } from "./price";
import { closeCheckout, findCheckout, hasStripe, isLive, isPaid, openCheckout, openVerification, readCheckout, readVerification, type Checkout, type StripeEvent, type Verification } from "../payments/stripe";

// Stripe tells us that something happened, and so does the person who comes back from there. Both only lead to the same
// question, how it stands now, so nothing is lost or done twice when one of them is late, missing or comes again.

export const IDENTITY_PAGE = "/account/identity";
/** What reviewed photo IDs count too. */
const DAYS = 365;
const DAY_MS = 86_400_000;
const BADGE_SOURCE = "Stripe Identity";
/** Somebody at LiberDoor has seen it, see checkByHand. */
const BY_HAND = "LiberDoor";
/** From then on somebody can have it done again: when their badge is reminded of for the first time. */
const SOON_MS = 14 * DAY_MS;

const checkSelect = {
  amountCents: true, badgeGivenAt: true, checkoutSessionId: true, expiresAt: true, id: true, nameOnId: true, next: true, paidAt: true, problem: true, status: true, userId: true, verificationSessionId: true,
} as const satisfies Prisma.IdentityCheckSelect;
export type Check = Prisma.IdentityCheckGetPayload<{ select: typeof checkSelect }>;

/** It is paid, and Stripe has not said yes. */
const isUnderWay = ({ status }: Check) => status === "FAILED" || status === "PAID" || status === "PROCESSING";
const newest = (userId: string, client: Pick<Tx, "identityCheck"> = prisma) =>
  client.identityCheck.findFirst({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: checkSelect, where: { isLive: isLive(), userId } });
export const canBeginAnew = ({ expiresAt, status }: Pick<Check, "expiresAt" | "status">) => status === "REFUNDED" || (status === "VERIFIED" && expiresAt!.getTime() - Date.now() < SOON_MS);

/**
 * Whether somebody still has to have their ID checked. Once is enough for this, also when the badge has run out since, and so is
 * a photo ID that an admin has approved.
 */
export async function needsCheck(client: Pick<Tx, "buyerBadge" | "identityCheck">, userId: string) {
  if (!hasStripe()) return false;
  if (await client.identityCheck.count({ take: 1, where: { isLive: isLive(), status: "VERIFIED", userId } })) return false;
  return !await client.buyerBadge.count({ take: 1, where: { badgeType: "VERIFIED_IDENTITY", buyerProfile: { userId }, isTest: false, status: "ACTIVE" } });
}

export async function requireIdentity(client: Pick<Tx, "buyerBadge" | "identityCheck">, userId: string, message: string) {
  if (await needsCheck(client, userId)) throw new AppError("ID_CHECK", message, { status: 409 });
}

/** Null for whoever needs no check any more. */
export type CheckAhead = {
  /** They have paid, and Stripe has not said yes yet. */
  isPaid: boolean;
  /** Null when it is paid already, or comes with their plan. */
  price: string | null;
} | null;

/** The check that will be asked for, so that a page can say so, and what it costs, before somebody does all the rest. */
export async function checkAhead(userId: string): Promise<CheckAhead> {
  if (!await needsCheck(prisma, userId)) return null;
  const [check, isIncluded] = await Promise.all([newest(userId), includesCheck(prisma, userId)]);
  const isPaid = Boolean(check && check.status !== "UNPAID" && check.status !== "REFUNDED");
  return { isPaid: isPaid && !isIncluded, price: isPaid || isIncluded ? null : checkPrice() };
}

/** After somebody else has changed the name of the account: an ID that said another one may fit now. */
export async function compareAgain(userId: string) {
  const check = await newest(userId);
  if (check?.status === "OTHER_NAME") await settle(check);
}

/** Where somebody stood the last time anybody asked Stripe. */
export const lastCheckStatus = async (userId: string) => (await newest(userId))?.status;

/** Where somebody stands, after asking Stripe about whatever is open. `isStale`: Stripe did not answer. */
export async function currentCheck(userId: string): Promise<{ check: Check | null; isStale: boolean }> {
  const check = await newest(userId);
  if (!check) return { check, isStale: false };
  try {
    await settle(check);
    return { check: await newest(userId), isStale: false };
  } catch (error) {
    await reportError("An ID check could not be read at Stripe.", error);
    return { check, isStale: true };
  }
}

/** The page at Stripe to go on with: paying, or showing the ID. Null when there is nothing to do there. */
export async function continueCheck(userId: string, next: string | undefined): Promise<string | null> {
  if (!hasStripe()) throw notFound();
  const site = configuredSiteOrigin();
  if (!site) throw new Error("SITE_URL is missing, so nobody could come back from Stripe.");
  const before = await newest(userId);
  if (before) await settle(before).catch((error: unknown) => { throw unavailable(error); });
  let check = await begun(userId);
  if (check.status === "UNPAID" && await includesCheck(prisma, userId)) check = await payNothing(check).catch((error: unknown) => { throw unavailable(error); });
  if (next && next !== check.next) await prisma.identityCheck.update({ data: { next }, select: { id: true }, where: { id: check.id } });
  try {
    if (check.status === "UNPAID") return await payAt(check, `${site}${IDENTITY_PAGE}`);
    if (check.status === "PAID" || check.status === "FAILED") return await showIdAt(check, `${site}${IDENTITY_PAGE}`);
    return null;
  } catch (error) {
    throw unavailable(error);
  }
}

/** The check that is open, or a new one when the last one is over. */
async function begun(userId: string): Promise<Check> {
  const check = await newest(userId);
  if (check && !canBeginAnew(check)) return check;
  await prisma.identityCheck.createMany({ data: { amountCents: priceInCents(), isLive: isLive(), userId }, skipDuplicates: true });
  return (await newest(userId))!;
}

/** It comes with the plan they have, or Stripe isn't needed for it. */
async function payNothing(check: Check) {
  if (check.checkoutSessionId && (await readCheckout(check.checkoutSessionId)).status === "open") await closeCheckout(check.checkoutSessionId);
  await prisma.identityCheck.updateMany({ data: { amountCents: 0, paidAt: new Date(), status: "PAID" }, where: { id: check.id, status: "UNPAID" } });
  return (await newest(check.userId))!;
}

async function payAt(check: Check, page: string) {
  const amountCents = priceInCents();
  const open = check.checkoutSessionId ? await readCheckout(check.checkoutSessionId) : null;
  if (open?.status === "open") {
    if (open.url && open.amount_total === amountCents) return open.url;
    await closeCheckout(open.id); // the price is another one by now
  }
  const session = await openCheckout({
    cancel_url: page,
    // For codes that LiberDoor hands out in Stripe's dashboard, "LAUNCH" for example.
    allow_promotion_codes: "true",
    client_reference_id: check.id,
    "line_items[0][price]": (await priceAtStripe()).id,
    "line_items[0][quantity]": "1",
    "metadata[check]": check.id,
    mode: "payment",
    // Paid at once, Apple Pay and Google Pay included. With a bank debit it takes days, and people would pay again meanwhile.
    "payment_method_types[0]": "card",
    success_url: page,
  }, `checkout:${check.id}:${check.checkoutSessionId ?? "first"}:${amountCents}`);
  await prisma.identityCheck.updateMany({ data: { amountCents, checkoutSessionId: session.id }, where: { id: check.id, status: "UNPAID" } });
  return session.url;
}

/** The same session for every try: Stripe goes on where the person stopped, and gives a new address each time. */
async function showIdAt(check: Check, page: string) {
  const open = check.verificationSessionId ? await readVerification(check.verificationSessionId) : null;
  if (open?.status === "requires_input" && open.url) return open.url;
  if (open && open.status !== "canceled") return null;
  const session = await openSession(check, page);
  await prisma.identityCheck.updateMany({ data: { redactedAt: null, verificationSessionId: session.id }, where: { id: check.id, status: { in: ["FAILED", "PAID"] } } });
  return session.url;
}

/** Somebody took the wrong ID, or it was read wrong. The same payment covers another one, and the first is forgotten. */
export async function anotherId(userId: string): Promise<string | null> {
  const check = await newest(userId);
  const site = configuredSiteOrigin();
  if (check?.status !== "OTHER_NAME" || !site) return null;
  try {
    const session = await openSession(check, `${site}${IDENTITY_PAGE}`);
    const { count } = await prisma.identityCheck.updateMany({
      data: { expiresAt: null, nameOnId: null, problem: null, redactedAt: null, status: "PAID", verificationSessionId: session.id, verifiedAt: null },
      where: { id: check.id, status: "OTHER_NAME", verificationSessionId: check.verificationSessionId },
    });
    if (!count) return null;
    await prisma.notification.deleteMany({ where: { type: "ID_OTHER_NAME", userId } });
    if (check.verificationSessionId) await forgetFormer(check.verificationSessionId);
    return session.url;
  } catch (error) {
    throw unavailable(error);
  }
}

/**
 * For whoever shows their ID to us instead, on a video call for example: nobody has to let Stripe compare their face. What an admin
 * has seen counts like Stripe's answer, for as long, and nothing of the ID is kept but the name.
 */
export async function checkByHand(adminId: string, userId: string, nameOnId: string) {
  if (!hasStripe()) throw notFound();
  if (adminId === userId) throw invalid("Another admin has to check your ID.");
  const sameName = async (client: Pick<Tx, "user">) => {
    const person = await client.user.findUnique({ select: { name: true, status: true }, where: { id: userId } });
    if (person?.status !== "ACTIVE") throw notFound();
    if (!isNamed(nameOnId, person.name ?? "")) throw invalid("The account has another name.", { name: `The account says ${person.name || "nothing"}. Change that first, if the account is theirs.` });
  };
  await sameName(prisma);
  if (!await needsCheck(prisma, userId)) throw conflict("This ID is verified already.");
  const before = await newest(userId);
  let check: Check;
  try {
    if (before) await settle(before);
    check = await begun(userId);
    if (check.status === "UNPAID") check = await payNothing(check);
  } catch (error) { throw unavailable(error); }
  const former = check.verificationSessionId;
  await inTransaction(async (tx) => {
    const { status, verificationSessionId } = await holdCheck(tx, check.id);
    if (status === "PROCESSING") throw conflict("Stripe is checking their ID right now. Load the page again in a minute.");
    if (!["FAILED", "OTHER_NAME", "PAID"].includes(status) || verificationSessionId !== former) throw conflict("This has changed in the meantime. Load the page again.");
    await sameName(tx);
    const now = new Date();
    await compareName(tx, await tx.identityCheck.update({
      data: { expiresAt: new Date(now.getTime() + DAYS * DAY_MS), nameOnId, problem: null, redactedAt: null, status: "OTHER_NAME", verificationSessionId: null, verifiedAt: now }, select: checkSelect, where: { id: check.id },
    }));
    await audit(tx, { action: "identity.checked", actorId: adminId, target: { id: userId, type: "user" } });
  });
  if (former) await forgetFormer(former);
  await verifyHomes(userId);
}

/** A new one after each that is over: the key is the last one's. */
const openSession = (check: Check, page: string) => openVerification({
  "metadata[check]": check.id,
  "options[document][require_live_capture]": "true",
  "options[document][require_matching_selfie]": "true",
  return_url: page,
  type: "document",
}, `identity:${check.id}:${check.verificationSessionId ?? "first"}`);

/** Writes down how a check stands at Stripe by now. The homes of whoever is verified by that are looked up at once. */
async function settle(check: Check) {
  await write(check);
  if (check.status !== "VERIFIED" && (await newest(check.userId))?.status === "VERIFIED") await verifyHomes(check.userId);
}

/** The check stands either way, and a home that is not verified by this is verified with a paper. */
const verifyHomes = (userId: string) => verifyHomesOf(userId).catch((error: unknown) => reportError("The homes of a checked seller could not be verified.", error));

async function write(check: Check) {
  if (check.status === "UNPAID" && check.checkoutSessionId) return paid(check.id, await readCheckout(check.checkoutSessionId));
  if (isUnderWay(check) && check.verificationSessionId) return seen(check.id, await readVerification(check.verificationSessionId));
  // They have changed the name of their account since.
  if (check.status === "OTHER_NAME") return inTransaction((tx) => holdCheck(tx, check.id).then((now) => (now.status === "OTHER_NAME" ? compareName(tx, now) : undefined)));
}

async function paid(checkId: string, checkout: Checkout) {
  if (!isPaid(checkout)) return;
  const { amount_total, id, payment_intent } = checkout;
  await prisma.identityCheck.updateMany({
    data: { ...(amount_total === null ? {} : { amountCents: amount_total }), checkoutSessionId: id, paidAt: new Date(), paymentIntentId: payment_intent, status: "PAID" }, where: { id: checkId, status: "UNPAID" },
  });
}

async function seen(checkId: string, { id, last_error, status, verified_outputs }: Verification) {
  await inTransaction(async (tx) => {
    const check = await holdCheck(tx, checkId);
    if (!isUnderWay(check) || check.verificationSessionId !== id) return;
    const change = (data: Prisma.IdentityCheckUpdateInput) => tx.identityCheck.update({ data, select: checkSelect, where: { id: checkId } });
    if (status === "canceled") return void await change({ problem: null, status: "PAID" });
    if (status === "processing") return void await change({ problem: null, status: "PROCESSING" });
    if (status === "requires_input") {
      const problem = last_error?.code ?? null;
      await change({ problem, status: problem ? "FAILED" : "PAID" });
      if (problem && check.status !== "FAILED") await notify(tx, "ID_CHECK_FAILED", check.userId, { at: Date.now(), checkId });
      return;
    }
    const nameOnId = [verified_outputs?.first_name, verified_outputs?.last_name].filter(Boolean).join(" ").trim();
    if (!nameOnId) throw new Error("Stripe verified an ID without saying the name on it.");
    const now = new Date();
    await compareName(tx, await change({ expiresAt: new Date(now.getTime() + DAYS * DAY_MS), nameOnId, problem: null, status: "OTHER_NAME", verifiedAt: now }), check.status);
  });
}

/** An ID says who its owner is, and only the same name on the account makes it this person's. */
async function compareName(tx: Tx, check: Check, before: Check["status"] = check.status) {
  const { name } = await tx.user.findUniqueOrThrow({ select: { name: true }, where: { id: check.userId } });
  if (isNamed(check.nameOnId!, name ?? "")) {
    await tx.identityCheck.update({ data: { status: "VERIFIED" }, select: { id: true }, where: { id: check.id } });
    await giveIdentityBadge(tx, check.userId);
    // What was said on the way here is no longer so, read or not.
    await tx.notification.deleteMany({ where: { type: { in: ["ID_CHECK_FAILED", "ID_CHECK_PAID", "ID_OTHER_NAME"] }, userId: check.userId } });
    await notify(tx, "ID_VERIFIED", check.userId, { checkId: check.id });
  } else if (before !== "OTHER_NAME") await notify(tx, "ID_OTHER_NAME", check.userId, { at: Date.now(), checkId: check.id });
}

/** The account, the profile and then the check, like everything else that changes them. */
async function holdCheck(tx: Tx, checkId: string) {
  const { userId } = await tx.identityCheck.findUniqueOrThrow({ select: { userId: true }, where: { id: checkId } });
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM public."IdentityCheck" WHERE id = ${checkId} FOR NO KEY UPDATE`;
  return tx.identityCheck.findUniqueOrThrow({ select: checkSelect, where: { id: checkId } });
}

/** Puts the badge on the buyer's profile, once for each check. For whoever has no profile yet, as soon as there is one. The profile is held. */
export async function giveIdentityBadge(tx: Tx, userId: string) {
  const now = new Date();
  const check = await tx.identityCheck.findFirst({ select: { expiresAt: true, id: true, verificationSessionId: true }, where: { badgeGivenAt: null, expiresAt: { gt: now }, isLive: isLive(), status: "VERIFIED", userId } });
  const profile = check && await tx.buyerProfile.findUnique({ select: { id: true }, where: { userId } });
  if (!profile) return;
  const badge = { badgeType: "VERIFIED_IDENTITY", buyerProfileId: profile.id } as const;
  await tx.buyerBadge.updateMany({ data: { endedAt: now, endedReason: "Replaced by a newer check.", status: "REVOKED" }, where: { ...badge, status: "ACTIVE" } });
  await tx.buyerBadge.create({ data: { ...badge, expiresAt: check.expiresAt, grantedAt: now, issuedAt: now, source: check.verificationSessionId ? BADGE_SOURCE : BY_HAND }, select: { id: true } });
  await tx.identityCheck.update({ data: { badgeGivenAt: now }, select: { id: true }, where: { id: check.id } });
}

/** "MAYA ELENA RIVERA" as people write it. */
const written = (name: string) => (name === name.toUpperCase() ? name.toLowerCase().replace(/(?<!\p{L})\p{L}/gu, (letter) => letter.toUpperCase()) : name);
export const accountNameFrom = (nameOnId: string) => fullName.safeParse(written(nameOnId)).data ?? null;

/** Gives the account the name on the ID. Not when papers with the other name are here already: then the ID may be somebody else's. */
export async function takeNameOnId(userId: string) {
  const check = await newest(userId);
  if (check?.status !== "OTHER_NAME") return;
  await inTransaction(async (tx) => {
    const now = await holdCheck(tx, check.id);
    if (now.status !== "OTHER_NAME") return;
    const name = accountNameFrom(now.nameOnId!);
    if (!name || await isOnPapers(userId, tx)) throw conflict("We can't change your name by ourselves, because it's on papers you sent us.");
    await tx.user.update({ data: { name }, select: { id: true }, where: { id: userId } });
    await compareName(tx, now);
  });
  await verifyHomes(userId);
}

/**
 * People close the page after paying, and a message from Stripe can get lost. Asks about the checks of the last days that are
 * still open.
 */
export async function settleOpen(deadline: number) {
  if (!hasStripe()) return 0;
  const open = await prisma.identityCheck.findMany({
    orderBy: { createdAt: "desc" }, select: checkSelect, take: 100,
    where: {
      createdAt: { gt: new Date(Date.now() - 7 * DAY_MS) }, isLive: isLive(),
      OR: [{ checkoutSessionId: { not: null }, status: "UNPAID" }, { status: { in: ["FAILED", "PAID", "PROCESSING"] }, verificationSessionId: { not: null } }],
    },
  });
  let changed = 0;
  let problem: unknown;
  for (const check of open) {
    if (Date.now() > deadline) break;
    await settle(check).catch((error: unknown) => { problem ??= error; }); // one that fails holds up nobody behind it
    if ((await newest(check.userId))?.status !== check.status) changed += 1;
  }
  if (problem) throw problem;
  return changed;
}

/** Whoever has paid and shown no ID an hour later hears of it once, and by mail a day after they paid. */
export const remindPaid = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string; paidAt: Date; userId: string }[]>`
  SELECT paid.id, paid."paidAt", paid."userId"::text AS "userId"
  FROM public."IdentityCheck" paid JOIN public."User" person ON person.id = paid."userId" AND person.status = 'ACTIVE'
  WHERE paid.status = 'PAID' AND paid."isLive" = ${isLive()} AND paid."paidAt" BETWEEN timezone('utc', now()) - interval '7 days' AND timezone('utc', now()) - interval '1 hour'
    AND NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = paid."userId" AND told."eventKey" = 'ID_CHECK_PAID:' || paid.id)
    AND paid.id <> ALL (${skip}::text[])
  ORDER BY paid."paidAt" LIMIT 1 FOR NO KEY UPDATE OF paid SKIP LOCKED`,
async (tx, { id, paidAt, userId }) => {
  await notify(tx, "ID_CHECK_PAID", userId, { checkId: id });
  await queueMail(tx, { at: new Date(Math.max(Date.now(), paidAt.getTime() + DAY_MS)), eventKey: `ID_CHECK_WAITS:${id}`, href: IDENTITY_PAGE, kind: "ID_CHECK_WAITS", subjectId: id, userId });
});

/** The badges from the time of Stripe's test keys, also those an admin gave by hand, once the real ones are there. Whoever has one is asked for a real check. */
export async function endTestBadges() {
  if (!isLive()) return 0;
  return prisma.$executeRaw`
    UPDATE public."BuyerBadge" badge SET status = 'REVOKED', "endedAt" = timezone('utc', now()), "endedReason" = 'It was only for testing.', "updatedAt" = timezone('utc', now())
    FROM public."BuyerProfile" profile
    WHERE profile.id = badge."buyerProfileId" AND badge.status = 'ACTIVE' AND badge."badgeType" = 'VERIFIED_IDENTITY' AND badge.source IN (${BADGE_SOURCE}, ${BY_HAND})
      AND NOT EXISTS (SELECT 1 FROM public."IdentityCheck" real WHERE real."userId" = profile."userId" AND real."isLive" AND real.status = 'VERIFIED')`;
}

/** The check that this payment was for. The payment may be news to us, when Stripe's first message got lost. Null for a plan. */
async function paidWith(paymentIntentId: string) {
  const find = () => prisma.identityCheck.findUnique({ select: { id: true }, where: { paymentIntentId } });
  const known = await find();
  if (known) return known;
  const checkout = await findCheckout(paymentIntentId);
  if (!checkout?.metadata?.check) return null;
  await paid(checkout.metadata.check, checkout);
  return find();
}

/** The check that came with the plan this payment was for. One that an admin has done was never Stripe's. */
async function cameWith(paymentIntentId: string) {
  const userId = await whoPaid(paymentIntentId);
  return userId ? prisma.identityCheck.findFirst({
    orderBy: { createdAt: "desc" }, select: { id: true },
    where: { amountCents: 0, isLive: isLive(), paidAt: { not: null }, status: { not: "REFUNDED" }, userId, NOT: { status: "VERIFIED", verificationSessionId: null } },
  }) : null;
}

/**
 * Its whole payment was given back, or somebody's bank took it back, so the check no longer counts, and neither does the badge it
 * gave. A home that was verified with it stays so until an admin takes that back.
 */
async function refunded(checkId: string) {
  await inTransaction(async (tx) => {
    const { badgeGivenAt, expiresAt, id, status, userId } = await holdCheck(tx, checkId);
    if (status === "REFUNDED") return;
    await tx.identityCheck.update({ data: { status: "REFUNDED" }, select: { id: true }, where: { id } });
    if (badgeGivenAt) {
      await tx.buyerBadge.updateMany({
        data: { endedAt: new Date(), endedReason: "The ID check was refunded.", status: "REVOKED" },
        // A newer check has given another one.
        where: { badgeType: "VERIFIED_IDENTITY", buyerProfile: { userId }, expiresAt, source: { in: [BADGE_SOURCE, BY_HAND] }, status: "ACTIVE" },
      });
    }
    await notify(tx, "ID_CHECK_REFUNDED", userId, { checkId: id });
  });
}

/** Something happened at Stripe. What it says is only taken for which check it is about: how that stands is asked for. */
export async function heardFromStripe({ data, type }: StripeEvent) {
  const object = data?.object ?? {};
  const id = String(object.id ?? "");
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    const check = await prisma.identityCheck.findUnique({ select: checkSelect, where: { id: String(object.client_reference_id ?? "") } });
    if (!check) return;
    const checkout = await readCheckout(id);
    // Somebody paid on two pages at once. Only a person can give the second payment back.
    if (check.status !== "UNPAID" && isPaid(checkout) && check.checkoutSessionId !== id) return reportError("Somebody paid for one ID check twice. Refund one of them in Stripe.", new Error(id));
    await paid(check.id, checkout);
  } else if (typeof type === "string" && type.startsWith("identity.verification_session.") && type !== "identity.verification_session.redacted") {
    const check = await prisma.identityCheck.findUnique({ select: checkSelect, where: { verificationSessionId: id } });
    if (check) await settle(check);
  } else if (((type === "charge.refunded" && object.refunded === true) || type === "charge.dispute.created") && typeof object.payment_intent === "string") {
    // A stolen card that bought a plan has bought the check as well. Whoever gets a refund from us keeps it.
    const check = await paidWith(object.payment_intent) ?? (type === "charge.dispute.created" ? await cameWith(object.payment_intent) : null);
    if (check) await refunded(check.id);
  }
}

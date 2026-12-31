// For *.database.test.ts files, which prove rules on the real local database (npm run test:database).
//
//   it("…", () => undone(async (tx) => {
//     const { buyerId, inviteId } = await waitingDeal(tx);
//     expect(await as(buyerId, () => declineInvite(null, form({ inviteId })))).toMatchObject({ ok: true });
//   }));
//
// Actions, routes and anything else that uses `prisma` see the test's own transaction, see setup.ts.
import { prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { dayKey } from "../../lib/format";
import { isConflict, type Tx } from "../core/db";
import { asOutage } from "../core/outage";
import { scope } from "./transaction";

export { as, sessionUser } from "./people";

const { host } = new URL(process.env.DATABASE_URL ?? "none:");
if (host !== "127.0.0.1:55322") throw new Error("These tests only run on the local database: npm run test:database.");

/**
 * Runs a test in one transaction, with what the site does after answering, and undoes everything it did. Once more when it got in
 * somebody's way, or waited too long for them: another file, or the local site, which sends its mails meanwhile.
 */
export async function undone(test: (tx: Tx) => Promise<void>) {
  const undo = new Error("Undone on purpose.");
  for (let attempt = 1; ; attempt += 1) {
    const error = await prisma.$transaction(async (tx) => {
      const later: Promise<unknown>[] = [];
      await scope.run({ later, savepoints: 0, tx }, () => test(tx)).finally(() => Promise.allSettled(later));
      await Promise.all(later);
      throw undo;
    }, { maxWait: 20_000, timeout: 50_000 }).catch((error: unknown) => error);
    if (error === undo) return;
    // Whoever waits too long gets the error of an outage.
    if (attempt === 3 || !(isConflict(error) || asOutage(error) !== error)) throw error;
  }
}

/**
 * For tests that commit real people because two connections have to see them: takes the buyers out of the search before
 * their rows go. The files run side by side, and whoever has just found a buyer still reads about them for a moment.
 */
export async function leaveSearch(userIds: string[]) {
  const { count } = await prisma.buyerProfile.updateMany({ data: { status: "PAUSED" }, where: { status: "ACTIVE", userId: { in: userIds } } });
  if (count) await sleep(1_000);
}

/** The day so many days from today in Los Angeles, as "2027-03-31". Not so many times 24 hours: before midnight that is a day off once the clocks change. */
export const inDays = (days: number) => new Date(Date.parse(`${dayKey(new Date())}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A form as the browser sends it. A list becomes one entry per value. */
export function form(fields: Record<string, number | string | (number | string)[]>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const one of [value].flat()) data.append(name, String(one));
  return data;
}

/** The error of something that has to be refused, leaving the transaction usable. */
export async function refusal(tx: Tx, attempt: () => Promise<unknown>) {
  await tx.$executeRaw`SAVEPOINT attempt`;
  try {
    await attempt();
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT attempt`;
    return error as Error;
  }
  throw new Error("This should have been refused.");
}

export async function person(tx: Tx, roles: ("ADMIN" | "BUYER" | "SELLER")[], name = "Test Person") {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data) VALUES (${id}::uuid, ${`${id}@test.invalid`}, 'authenticated', 'authenticated', ${JSON.stringify({ name })}::jsonb)`;
  await tx.user.update({ data: { name, roles }, where: { id } });
  return id;
}

export async function seller(tx: Tx, name = "Nora Ellison") {
  const id = await person(tx, ["SELLER"], name);
  const approved = { reviewedAt: new Date(), status: "APPROVED" } as const;
  await tx.sellerAccess.upsert({ create: { ...approved, userId: id }, update: approved, where: { userId: id } });
  return id;
}

/** An active buyer who wants a house in Pasadena up to $1.2M. */
export async function buyer(tx: Tx, name = "Maya Rivera", profile: Partial<Parameters<Tx["buyerProfile"]["create"]>[0]["data"]> = {}) {
  const userId = await person(tx, ["BUYER"], name);
  const area = await tx.serviceArea.findFirstOrThrow({ select: { id: true }, where: { slug: "pasadena" } });
  const { id } = await tx.buyerProfile.create({
    data: {
      budgetMax: 1_200_000, desiredServiceAreas: { create: { position: 0, serviceAreaId: area.id } }, homeTypes: ["HOME"],
      publishedAt: new Date(), status: "ACTIVE", userId, ...profile,
    } as Parameters<Tx["buyerProfile"]["create"]>[0]["data"],
    select: { id: true },
  });
  return { profileId: id, userId };
}

/** A verified home in Pasadena, ready to invite with. */
export async function home(tx: Tx, ownerUserId: string, facts: Record<string, unknown> = {}) {
  const { id } = await tx.sellerProperty.create({
    data: {
      addressLine1: `${Math.ceil(Math.random() * 999_999_999)} Test Grove Ave`, bathrooms: 2, bedrooms: 3, city: "Pasadena", ownerUserId, price: 1_100_000,
      propertyType: "HOME", squareFeet: 1_600, state: "CA", zip: "91104", ...facts,
    },
    select: { id: true },
  });
  const { identityVersion } = await tx.sellerProperty.findUniqueOrThrow({ select: { identityVersion: true }, where: { id } });
  await tx.sellerProperty.update({
    data: {
      attestationVersion: "test", authorityAttestedAt: new Date(), authorityAttestedByUserId: ownerUserId, authorityAttestedIdentityVersion: identityVersion,
      ownershipVerificationStatus: "APPROVED",
    },
    where: { id },
  });
  return id;
}

export async function invite(tx: Tx, { hours = 48, profileId, propertyId, sellerId }: { hours?: number; profileId: string; propertyId: string; sellerId: string }) {
  const { identityVersion } = await tx.sellerProperty.findUniqueOrThrow({ select: { identityVersion: true }, where: { id: propertyId } });
  const { conversation, id } = await tx.invite.create({
    data: {
      buyerProfileId: profileId, expiresAt: new Date(Date.now() + hours * 3_600_000), message: "Hello.", openingTemplateKey: "SELLER_MORE_DETAILS",
      openingTemplateVersion: 1, propertyId, propertyIdentityVersion: identityVersion, sellerId,
    },
    select: { conversation: { select: { id: true } }, id: true },
  }).then(async ({ id }) => tx.invite.findUniqueOrThrow({ select: { conversation: { select: { id: true } }, id: true }, where: { id } }));
  return { conversationId: conversation!.id, inviteId: id };
}

/** A seller, a buyer, a home and an unanswered invite between them. */
export async function waitingDeal(tx: Tx, { hours, price = 1_100_000 }: { hours?: number; price?: number | null } = {}) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx);
  const propertyId = await home(tx, sellerId, { price });
  return { buyerId, profileId, propertyId, sellerId, ...await invite(tx, { hours, profileId, propertyId, sellerId }) };
}

export async function write(tx: Tx, conversationId: string, senderUserId: string, body = "Hello there") {
  return tx.message.create({ data: { body, clientMessageId: randomUUID(), conversationId, kind: "FREE_TEXT", senderUserId }, select: { id: true, seq: true } });
}

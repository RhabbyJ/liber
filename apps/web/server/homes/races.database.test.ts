import { prisma, Prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { agreedTo, type Ending } from "../../lib/property-ending";
import type { SessionUser } from "../authz";
import type { Tx } from "../core/db";
import { AppError } from "../core/errors";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { sendInvite } from "../invites/send";
import { buyer, home, leaveSearch, seller, sessionUser } from "../test/database";
import { finishUpload } from "../uploads/finish";
import { startUpload } from "../uploads/start";
import { arrive } from "../uploads/storage.test-helper";
import { addHome } from "./add";
import { archiveHome, changeAddress } from "./change";
import { sendForReview } from "./ownership";

vi.mock("../uploads/storage", async () => (await import("../uploads/storage.test-helper")).fakeStorage);
beforeAll(() => { vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", ""); vi.stubEnv("MAPBOX_LOOKUP_TOKEN", ""); vi.stubEnv("MELISSA_LICENSE_KEY", ""); });
afterAll(() => { vi.unstubAllEnvs(); });

const db = prisma as unknown as Tx;
const nothing: Ending = { chats: 0, invites: 0, letters: [], photos: 0, proof: false, tours: [], which: false };
const OAK = { city: null, street: "1200 Oak Street", unit: null, zip: "91104" };
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\nstartxref\n9\n%%EOF");

/**
 * Two requests at the same moment need two real connections, so this seller, and the guests a test invites, have real rows
 * until it is over. Several rounds, because every race can go either way.
 */
async function meanwhile(test: (user: SessionUser, guests: string[]) => Promise<void>, rounds = 4) {
  for (let round = 0; round < rounds; round += 1) {
    const user = (await sessionUser(db, await prisma.$transaction((tx) => seller(tx))))!;
    const guests: string[] = [];
    try {
      await test(user, guests);
    } finally {
      await leaveSearch(guests);
      await forget([user.id, ...guests]);
    }
  }
}

async function forget(ids: string[]) {
  const people = Prisma.sql`(${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`;
  const homes = Prisma.sql`(SELECT id FROM public."SellerProperty" WHERE "ownerUserId" IN ${people})`;
  const invites = Prisma.sql`(SELECT id FROM public."Invite" WHERE "sellerId" IN ${people})`;
  const talks = Prisma.sql`(SELECT id FROM public."Conversation" WHERE "inviteId" IN ${invites})`;
  const profiles = Prisma.sql`(SELECT id FROM public."BuyerProfile" WHERE "userId" IN ${people})`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`; // invites cannot be deleted otherwise
    for (const rows of [
      Prisma.sql`"Message" WHERE "conversationId" IN ${talks}`, Prisma.sql`"ConversationParticipant" WHERE "conversationId" IN ${talks}`, Prisma.sql`"Conversation" WHERE "inviteId" IN ${invites}`,
      Prisma.sql`"Invite" WHERE "sellerId" IN ${people}`, Prisma.sql`"VerificationDocument" WHERE "propertyId" IN ${homes}`, Prisma.sql`"PropertyImage" WHERE "propertyId" IN ${homes}`,
      Prisma.sql`"UploadSession" WHERE "ownerUserId" IN ${people}`, Prisma.sql`"SellerProperty" WHERE "ownerUserId" IN ${people}`,
      Prisma.sql`buyer_desired_service_areas WHERE buyer_profile_id IN ${profiles}`, Prisma.sql`"BuyerProfile" WHERE "userId" IN ${people}`, Prisma.sql`"SellerAccess" WHERE "userId" IN ${people}`,
      Prisma.sql`"Notification" WHERE "userId" IN ${people}`, Prisma.sql`"EmailOutbox" WHERE "userId" IN ${people}`, Prisma.sql`"User" WHERE id IN ${people}`,
    ]) await tx.$executeRaw`DELETE FROM public.${rows}`;
    await tx.$executeRaw`DELETE FROM auth.users WHERE id IN ${people}`;
  });
}

/** The answers to several requests at the same moment. A refusal is its code; anything else would be a fault. */
const together = (...attempts: (() => Promise<unknown>)[]) => Promise.all(attempts.map(async (attempt) => {
  try {
    return await attempt();
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}));
const rowOf = (id: string) => prisma.sellerProperty.findUniqueOrThrow({ where: { id } });

/** A file that has arrived and only waits for the check. */
async function sent(user: SessionUser, purpose: Parameters<typeof startUpload>[1]["purpose"], bytes: Uint8Array, type: "application/pdf" | "image/jpeg") {
  const id = randomUUID();
  const open = await startUpload(user, { id, name: "file", purpose, size: bytes.length, type });
  if ("url" in open) arrive(open.url, bytes);
  return id;
}
const picture = () => sharp({ create: { background: "#7a9", channels: 3, height: 300, width: 400 } }).jpeg().toBuffer();

describe("at the same moment", () => {
  it("three presses add one home", () => meanwhile(async (user) => {
    const added = await together(...[1, 2, 3].map(() => () => addHome(user, { ...OAK, type: "HOME" })));
    expect(new Set(added.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(await prisma.sellerProperty.count({ where: { ownerUserId: user.id } })).toBe(1);
  }));

  it("one address never becomes two homes", () => meanwhile(async (user) => {
    const [first, second] = [await home(db, user.id), await home(db, user.id)];
    const answers = await together(
      ...[first, second].map((homeId) => () => changeAddress(user, { ...OAK, agreed: agreedTo({ ...nothing, proof: true }), homeId, version: 1 })), () => addHome(user, { ...OAK, type: "HOME" }),
    );
    const { addressFingerprint } = await prisma.sellerProperty.findFirstOrThrow({ where: { addressLine1: "1200 Oak St", ownerUserId: user.id } });
    expect(await prisma.sellerProperty.count({ where: { addressFingerprint, ownerUserId: user.id } })).toBe(1);
    expect(answers.filter((answer) => answer === "CONFLICT").length).toBeGreaterThan(0);
  }));

  it("a file that is checked twice counts once", () => meanwhile(async (user) => {
    const homeId = await home(db, user.id);
    await prisma.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id: homeId } });
    const photo = await sent(user, { homeId, kind: "PHOTO", version: 1 }, await picture(), "image/jpeg");
    const paper = await sent(user, { evidence: "GOVERNMENT_ID", homeId, kind: "OWNERSHIP", version: 1 }, PDF, "application/pdf");
    const answers = await together(...[photo, photo, paper, paper].map((id) => () => finishUpload(user, id)));
    expect(answers).toEqual([{ photo: expect.objectContaining({ id: photo }) }, answers[0], { documentId: paper }, { documentId: paper }]);
    expect(await prisma.propertyImage.count({ where: { propertyId: homeId } })).toBe(1);
    expect(await prisma.verificationDocument.count({ where: { propertyId: homeId } })).toBe(1);
  }));

  it("two photos never both become the last one there is room for", () => meanwhile(async (user) => {
    const homeId = await home(db, user.id);
    await prisma.propertyImage.createMany({ data: Array.from({ length: 49 }, (_, index) => ({ propertyId: homeId, propertyIdentityVersion: 1, storagePath: `${homeId}/${index}` })) });
    const bytes = await picture();
    const two = [await sent(user, { homeId, kind: "PHOTO", version: 1 }, bytes, "image/jpeg"), await sent(user, { homeId, kind: "PHOTO", version: 1 }, bytes, "image/jpeg")];
    const answers = await together(...two.map((id) => () => finishUpload(user, id)));
    expect(answers.filter((answer) => answer === "CONFLICT")).toHaveLength(1);
    expect(await prisma.propertyImage.count({ where: { propertyId: homeId } })).toBe(50);
  }));

  it("papers are never in review for an address they were not sent for", () => meanwhile(async (user) => {
    const homeId = await home(db, user.id);
    await prisma.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id: homeId } });
    for (const evidence of ["GOVERNMENT_ID", "PROPERTY_ADDRESS_PROOF"] as const) await finishUpload(user, await sent(user, { evidence, homeId, kind: "OWNERSHIP", version: 1 }, PDF, "application/pdf"));
    const [review, moved] = await together(() => sendForReview(user, { homeId, statement: "yes", version: 1 }), () => changeAddress(user, { ...OAK, homeId, version: 1 }));
    // Either the review came too late, or the new address took the home out of it again, and the seller is told.
    expect(moved).toEqual({ ask: null, review: review !== "HOME_CHANGED" });
    expect(await rowOf(homeId)).toMatchObject({ authorityAttestedAt: null, identityVersion: 2, ownershipVerificationStatus: "NOT_SUBMITTED" });
    expect(await prisma.verificationDocument.count({ where: { propertyId: homeId, propertyIdentityVersion: 2, reviewStatus: "PENDING" } })).toBe(2);
  }));

  it("a chat that begins while its home goes into the archive is asked about first", () => meanwhile(async (user, guests) => {
    const homeId = await home(db, user.id);
    const { profileId, userId } = await prisma.$transaction((tx) => buyer(tx));
    guests.push(userId);
    await sendInvite(user.id, { buyerProfileId: profileId, homeId, note: undefined, opening: "SELLER_MORE_DETAILS" });
    const { id: inviteId } = await prisma.invite.findFirstOrThrow({ where: { propertyId: homeId } });
    let archiving: Promise<unknown> | undefined;
    await prisma.$transaction(async (tx) => {
      await acceptDeal(tx, await lockMyDeal(tx, userId, { inviteId }));
      archiving = archiveHome(user, { agreed: agreedTo({ ...nothing, invites: 1 }), homeId });
      await sleep(300);
    });
    expect(await archiving).toEqual({ ask: { ...nothing, chats: 1 } });
    expect((await rowOf(homeId)).archivedAt).toBeNull();
  }, 1));

  it("no invite stays open for a home that goes into the archive", () => meanwhile(async (user, guests) => {
    const homeId = await home(db, user.id);
    const { profileId, userId } = await prisma.$transaction((tx) => buyer(tx));
    guests.push(userId);
    const [invited, archived] = await together(
      () => sendInvite(user.id, { buyerProfileId: profileId, homeId, note: undefined, opening: "SELLER_MORE_DETAILS" }), () => archiveHome(user, { homeId }),
    );
    // Either the archive came first, or the seller is told that an invite would end.
    const tooLate = invited === "HOME_NOT_READY";
    expect(archived).toEqual({ ask: tooLate ? null : { ...nothing, invites: 1 } });
    expect([Boolean((await rowOf(homeId)).archivedAt), await prisma.invite.count({ where: { propertyId: homeId } })]).toEqual(tooLate ? [true, 0] : [false, 1]);
  }));
});

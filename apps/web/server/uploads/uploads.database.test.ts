import type { UploadPurpose } from "@liber/validators";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { buyer, home, person, refusal, seller, sessionUser, undone } from "../test/database";
import { finishUpload } from "./finish";
import { jobs } from "./jobs";
import { startUpload } from "./start";
import { deletePhotos, returnPhotos } from "../homes/photos";
import { arrive, fakeStorage, filesOf, smallPdf } from "./storage.test-helper";

vi.mock("./storage", async () => (await import("./storage.test-helper")).fakeStorage);
afterEach(() => { vi.unstubAllEnvs(); });

const PDF = await smallPdf();
const picture = (width = 400) => sharp({ create: { background: "#7a9", channels: 3, height: 300, width } }).jpeg().toBuffer();
const photoOf = (homeId: string, version = 1): UploadPurpose => ({ homeId, kind: "PHOTO", version });
const proofOf = (homeId: string): UploadPurpose => ({ evidence: "PROPERTY_ADDRESS_PROOF", homeId, kind: "OWNERSHIP", version: 1 });

/** Everything one file goes through. Leave out what this test does by hand. */
async function send(tx: Tx, userId: string, purpose: UploadPurpose, bytes: Uint8Array, { id = randomUUID(), name = "C:\\fakepath\\My  file.jpg", order, size = bytes.length, type = "image/jpeg" }: {
  id?: string; name?: string; order?: number; size?: number; type?: string;
} = {}) {
  const user = (await sessionUser(tx, userId))!;
  const started = await startUpload(user, { id, name, purpose, size, type });
  if ("url" in started) arrive(started.url, bytes);
  return { id, result: await finishUpload(user, id, { order }) };
}
const statusOf = async (tx: Tx, id: string) => (await tx.uploadSession.findUnique({ where: { id } }))?.status;
const run = (name: string) => jobs.find((job) => job.name === name)!.run({ deadline: Date.now() + 20_000, now: new Date() });

describe("a photo", () => {
  it("counts once it was checked, however often the browser asks, and nothing of the original stays", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { changedAt: new Date("2026-01-05T18:00:00Z") });
    const { id, result } = await send(tx, sellerId, photoOf(homeId), await picture(), { order: 7 });
    expect(result).toMatchObject({ photo: { caption: null, height: 300, id, order: 7, width: 400, widths: [320, 400] } });
    expect((await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).changedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(filesOf(id)).toEqual(["320.webp", "400.webp"]);
    const user = (await sessionUser(tx, sellerId))!;
    expect(await finishUpload(user, id)).toEqual(result);
    expect(await startUpload(user, { id, name: "", purpose: photoOf(homeId), size: 5, type: "image/jpeg" })).toEqual({ done: result });
    expect(await tx.propertyImage.count({ where: { propertyId: homeId } })).toBe(1);
    // Its name could tell something about the person.
    expect((await tx.uploadSession.findUniqueOrThrow({ where: { id } })).originalFilename).toBe("photo");
  }));

  it("has to be one, whatever the browser calls it", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const whole = await picture();
    for (const bytes of [Buffer.from("<html>no picture</html>"), PDF, whole.subarray(0, whole.length / 2)]) {
      expect(await refusal(tx, () => send(tx, sellerId, photoOf(homeId), bytes))).toMatchObject({ code: "BAD_FILE" });
    }
    expect(await refusal(tx, () => send(tx, sellerId, photoOf(homeId), whole, { size: whole.length + 1 }))).toMatchObject({ code: "UPLOAD_GONE" });
    expect(await tx.propertyImage.count({ where: { propertyId: homeId } })).toBe(0);
  }));

  it("that never arrived is asked for again under the same id", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const user = (await sessionUser(tx, sellerId))!;
    const file = { id: randomUUID(), name: "a.jpg", purpose: photoOf(await home(tx, sellerId)), size: 9, type: "image/jpeg" };
    const first = await startUpload(user, file);
    expect(await refusal(tx, () => finishUpload(user, file.id))).toMatchObject({ code: "UPLOAD_MISSING" });
    expect(await startUpload(user, file)).toEqual(first);
    if ("url" in first) arrive(first.url, Buffer.from("123456789"));
    // It is there, only the answer got lost: nothing has to be sent again.
    expect(await startUpload(user, file)).toEqual({ url: null });
  }));

  it("is only taken from the owner, for a home as it is now, up to fifty", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const bytes = await picture();
    const stranger = await seller(tx, "Other Seller");
    expect(await refusal(tx, () => send(tx, stranger, photoOf(homeId), bytes))).toMatchObject({ code: "NOT_FOUND" });
    const started = { id: randomUUID(), name: "", purpose: photoOf(homeId), size: bytes.length, type: "image/jpeg" };
    const answer = await startUpload((await sessionUser(tx, sellerId))!, started);
    expect(await refusal(tx, async () => startUpload((await sessionUser(tx, stranger))!, started))).toMatchObject({ code: "UPLOAD_GONE" });
    expect(await refusal(tx, async () => finishUpload((await sessionUser(tx, stranger))!, started.id))).toMatchObject({ code: "UPLOAD_GONE" });

    if ("url" in answer) arrive(answer.url, bytes);
    await tx.sellerProperty.update({ data: { addressLine1: "9 Other Street" }, where: { id: homeId } });
    expect(await refusal(tx, async () => finishUpload((await sessionUser(tx, sellerId))!, started.id))).toMatchObject({ code: "HOME_CHANGED" });

    await tx.propertyImage.createMany({ data: Array.from({ length: 49 }, (_, index) => ({ propertyId: homeId, propertyIdentityVersion: 2, storagePath: `${homeId}/full-${index}` })) });
    const two = [randomUUID(), randomUUID()];
    for (const id of two) {
      const open = await startUpload((await sessionUser(tx, sellerId))!, { ...started, id, purpose: photoOf(homeId, 2) });
      if ("url" in open) arrive(open.url, bytes);
    }
    expect(await finishUpload((await sessionUser(tx, sellerId))!, two[0]!)).toMatchObject({ photo: { id: two[0] } });
    expect(await refusal(tx, async () => finishUpload((await sessionUser(tx, sellerId))!, two[1]!))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("50 photos") });
    expect(await refusal(tx, () => send(tx, sellerId, photoOf(homeId, 2), bytes))).toMatchObject({ code: "CONFLICT" });
    // A page that still shows the former address: its photos are of another home.
    expect(await refusal(tx, () => send(tx, sellerId, photoOf(homeId), bytes))).toMatchObject({ code: "HOME_CHANGED" });

    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    expect(await refusal(tx, () => send(tx, sellerId, photoOf(homeId), bytes))).toMatchObject({ code: "HOME_ARCHIVED" });
  }));

  it("can be prepared by a seller who still waits, not by one on hold", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    await send(tx, sellerId, photoOf(homeId), await picture());
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect(await refusal(tx, async () => send(tx, sellerId, photoOf(homeId), await picture()))).toMatchObject({ code: "FORBIDDEN" });
  }));
});

describe("a document", () => {
  it("replaces the one nobody has decided about, and is stored as what it really is", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
    const first = await send(tx, sellerId, proofOf(homeId), PDF, { type: "image/png" });
    const otherKind = await send(tx, sellerId, { evidence: "GOVERNMENT_ID", homeId, kind: "OWNERSHIP", version: 1 }, await picture());
    const second = await send(tx, sellerId, proofOf(homeId), PDF, { name: `${"long ".repeat(60)}.pdf`, type: "application/pdf" });
    const rows = await tx.verificationDocument.findMany({ where: { propertyId: homeId } });
    const row = (id: string) => rows.find((document) => document.id === id);
    expect(row(first.id)).toMatchObject({ mimeType: "application/pdf", originalFilename: "My file.jpg", reviewStatus: "WITHDRAWN" });
    expect(row(second.id)).toMatchObject({ buyerProfileId: null, documentType: "OWNERSHIP", isRendered: true, ownershipEvidenceKind: "PROPERTY_ADDRESS_PROOF", propertyIdentityVersion: 1, reviewStatus: "PENDING", userId: sellerId });
    expect(row(second.id)!.originalFilename).toMatch(/^long .{100,120}\.pdf$/);
    expect(row(otherKind.id)).toMatchObject({ mimeType: "image/jpeg", reviewStatus: "PENDING" });
    // What was sent is gone. Kept is only what the server made of it, and its size and mark are those of the new file.
    expect(filesOf(second.id)).toEqual(["file"]);
    const stored = await fakeStorage.readFile(row(second.id)!.storageBucket, row(second.id)!.storagePath);
    expect(stored).not.toEqual(new Uint8Array(PDF));
    expect(row(second.id)).toMatchObject({ fileSha256: createHash("sha256").update(stored!).digest("hex"), fileSizeBytes: stored!.length });
    // Sending a better one while somebody reviews keeps the place in the queue.
    expect((await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).ownershipVerificationStatus).toBe("PENDING");
  }));

  it("never touches an approval", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    expect(await refusal(tx, () => send(tx, sellerId, proofOf(homeId), PDF, { type: "application/pdf" }))).toMatchObject({ code: "CONFLICT" });
    // Approved after the upload began.
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
    const user = (await sessionUser(tx, sellerId))!;
    const file = { id: randomUUID(), name: "a.pdf", purpose: proofOf(homeId), size: PDF.length, type: "application/pdf" };
    const open = await startUpload(user, file);
    if ("url" in open) arrive(open.url, PDF);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "APPROVED" }, where: { id: homeId } });
    expect(await refusal(tx, () => finishUpload(user, file.id))).toMatchObject({ code: "CONFLICT" });
    expect((await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).ownershipVerificationStatus).toBe("APPROVED");
    expect(await tx.verificationDocument.count({ where: { propertyId: homeId } })).toBe(0);
  }));

  it("of a buyer needs a profile, and the approved one counts until the new one is decided", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const purpose: UploadPurpose = { kind: "PRE_APPROVAL" };
    const first = await send(tx, userId, purpose, PDF, { type: "application/pdf" });
    await tx.verificationDocument.update({ data: { reviewStatus: "APPROVED" }, where: { id: first.id } });
    const second = await send(tx, userId, purpose, PDF, { type: "application/pdf" });
    const third = await send(tx, userId, purpose, PDF, { type: "application/pdf" });
    const states = await tx.verificationDocument.findMany({ select: { id: true, reviewStatus: true }, where: { buyerProfileId: profileId } });
    expect(new Map(states.map(({ id, reviewStatus }) => [id, reviewStatus]))).toEqual(new Map([[first.id, "APPROVED"], [second.id, "WITHDRAWN"], [third.id, "PENDING"]]));

    const newcomer = await person(tx, ["BUYER"]);
    expect(await refusal(tx, () => send(tx, newcomer, purpose, PDF, { type: "application/pdf" }))).toMatchObject({ code: "CONFLICT" });
    const sellerId = await seller(tx);
    expect(await refusal(tx, () => send(tx, sellerId, purpose, PDF, { type: "application/pdf" }))).toMatchObject({ code: "NOT_FOUND" });
    const homeId = await home(tx, sellerId);
    expect(await refusal(tx, () => send(tx, userId, proofOf(homeId), PDF, { type: "application/pdf" }))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("that nobody could look at is refused in words, and nothing of it is kept", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const id = randomUUID();
    expect(await refusal(tx, () => send(tx, userId, { kind: "PRE_APPROVAL" }, Buffer.from("%PDF-1.7 and nothing else"), { id, type: "application/pdf" }))).toMatchObject({
      code: "BAD_FILE", message: "This PDF can't be opened. Save it again, or send a photo of it.",
    });
    expect(filesOf(id)).toEqual([]);
    expect(await tx.verificationDocument.count({ where: { buyerProfileId: profileId } })).toBe(0);
  }));
});

describe("cleaning up", () => {
  async function age(tx: Tx, id: string, minutes: number) {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`; // a trigger keeps updatedAt at now
    await tx.$executeRaw`
      UPDATE public."UploadSession" SET "expiresAt" = "expiresAt" - make_interval(mins => ${minutes}::integer), "updatedAt" = "updatedAt" - make_interval(mins => ${minutes}::integer)
      WHERE id = ${id}`;
    await tx.$executeRaw`SET LOCAL session_replication_role = origin`;
  }

  it("removes what nobody finished, but never what counts", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const user = (await sessionUser(tx, sellerId))!;
    const kept = await send(tx, sellerId, photoOf(homeId), await picture());
    const open = async () => {
      const id = randomUUID();
      const started = await startUpload(user, { id, name: "", purpose: photoOf(homeId), size: 3, type: "image/jpeg" });
      if ("url" in started) arrive(started.url, Buffer.from("abc"));
      return id;
    };
    const [old, fresh] = [await open(), await open()];
    // Open for an hour, and the address it was sent to works for two.
    await age(tx, old, 60 + 131);
    await age(tx, kept.id, 60 * 24 * 30);
    await run("Clear unfinished uploads");
    expect([await statusOf(tx, old), filesOf(old)]).toEqual(["CLEANED", []]);
    expect([await statusOf(tx, fresh), filesOf(fresh)]).toEqual(["PENDING", ["original"]]);
    expect([await statusOf(tx, kept.id), filesOf(kept.id)]).toEqual(["FINALIZED", ["320.webp", "400.webp"]]);

    await run("Forget finished uploads");
    expect([await statusOf(tx, kept.id), filesOf(kept.id)]).toEqual([undefined, ["320.webp", "400.webp"]]);
    expect(await statusOf(tx, old)).toBe("CLEANED");
    // Chosen again it is the same photo. As one that was deleted, or for another address, it has to come as a new one.
    const again = (version = 1) => startUpload(user, { id: kept.id, name: "", purpose: { homeId, kind: "PHOTO", version }, size: 3, type: "image/jpeg" });
    expect(await again()).toEqual({ done: { photo: expect.objectContaining({ id: kept.id }) } });
    expect(await refusal(tx, () => again(2))).toMatchObject({ code: "UPLOAD_GONE" });
    await deletePhotos(user, { homeId, photoIds: [kept.id], version: 1 });
    expect(await refusal(tx, () => again())).toMatchObject({ code: "UPLOAD_GONE" });
  }));

  it("does not forget a photo that is deleted in the same moment", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const user = (await sessionUser(tx, sellerId))!;
    const { id } = await send(tx, sellerId, photoOf(homeId), await picture());
    await age(tx, id, 60 * 24 * 400);
    const target = { homeId, photoIds: [id], version: 1 };
    const removing = vi.spyOn(fakeStorage, "removeFiles").mockImplementationOnce(() => deletePhotos(user, target));
    await run("Forget finished uploads");
    removing.mockRestore();
    expect(await statusOf(tx, id)).toBe("UPLOADED");
    await returnPhotos(user, target);
    expect(await tx.propertyImage.findUniqueOrThrow({ where: { id } })).toMatchObject({ propertyIdentityVersion: 1 });
  }));
});

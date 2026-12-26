import { afterEach, describe, expect, it, vi } from "vitest";
import { admin, homePaper, testingOn } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { as, form, person, refusal, seller, sessionUser, undone } from "../test/database";
import { jobs } from "../uploads/jobs";
import { fakeStorage, filesOf } from "../uploads/storage.test-helper";
import { startUpload } from "../uploads/start";
import { approveHome, homePapers, homeState, rejectHome } from "../verification/homes";
import { changeAddress, removePaper, reusePhotoId, sendForReview, testOwnHome } from "./actions";
import { homePage } from "./page";
import { homeStatuses } from "./status";

vi.mock("../uploads/storage", async () => (await import("../uploads/storage.test-helper")).fakeStorage);
afterEach(() => { vi.unstubAllEnvs(); });

/** A home with an address and nothing else. */
async function draft(tx: Tx, ownerUserId: string, facts: Record<string, unknown> = {}) {
  const { id } = await tx.sellerProperty.create({ data: { addressLine1: "1200 Oak St", city: "Pasadena", ownerUserId, propertyType: "HOME", state: "CA", zip: "91104", ...facts }, select: { id: true } });
  return id;
}
const send = (who: string, homeId: string, fields: Record<string, number | string> = {}) => as(who, () => sendForReview(null, form({ homeId, statement: "yes", version: 1, ...fields })));
const kindOf = async (tx: Tx, sellerId: string, homeId: string) => (await homeStatuses(sellerId, [homeId], tx)).get(homeId)?.kind;
const pageOf = async (tx: Tx, who: string, homeId: string) => homePage((await sessionUser(tx, who))!, homeId);
const seenAs = async (tx: Tx, homeId: string) => {
  const home = await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } });
  return { propertyId: homeId, seen: homeState(home, await homePapers(tx, home)) };
};

describe("sending a home for review", () => {
  it("needs the address, both papers and the seller's word, but no price and no photo", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await draft(tx, sellerId);
    // Everything that is missing at once, so nobody comes back for a second round.
    expect(await send(sellerId, homeId, { statement: "" })).toMatchObject({ errors: { statement: "Confirm that you own this home or may sell it." }, message: "Add both papers first." });
    expect(await send(sellerId, homeId)).toMatchObject({ code: "INVALID", message: "Add both papers first." });
    await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    expect(await send(sellerId, homeId)).toMatchObject({ message: "Add a bill or tax statement first." });
    await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF");
    expect(await send(sellerId, homeId, { statement: "" })).toMatchObject({ errors: { statement: "Confirm that you own this home or may sell it." } });
    expect(await kindOf(tx, sellerId, homeId)).toBe("NEEDS_PROOF");
    expect(await send(sellerId, homeId)).toEqual({ message: expect.stringMatching(/^Sent for review/), ok: true });
    expect(await kindOf(tx, sellerId, homeId)).toBe("IN_REVIEW");
    // A second press changes nothing, not even since when it waits.
    const since = (await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).authorityAttestedAt;
    expect(await send(sellerId, homeId)).toMatchObject({ ok: true });
    expect((await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).authorityAttestedAt).toEqual(since);

    const nowhere = await draft(tx, sellerId, { addressLine1: null, city: null, state: null, zip: null });
    expect(await send(sellerId, nowhere)).toMatchObject({ message: "Add the address first. It has to be on the bill." });
  }));

  it("after a refusal needs only the paper that was wrong", () => undone(async (tx) => {
    const [sellerId, adminId] = [await seller(tx), await admin(tx)];
    const homeId = await draft(tx, sellerId);
    await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID", { ago: 9 });
    await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF", { ago: 9 });
    await send(sellerId, homeId);
    await rejectHome(adminId, { ...await seenAs(tx, homeId), reason: "ID_INVALID" });
    const page = (await pageOf(tx, sellerId, homeId))!;
    expect(page.status).toEqual({ kind: "REJECTED", reason: "The photo ID has expired or can't be read." });
    expect(page.ownership.toSend).toEqual({ address: false, photoId: true });
    expect(page.ownership.papers.address).toMatchObject({ removable: false, state: "PENDING" });
    expect(await send(sellerId, homeId)).toMatchObject({ message: "Add your photo ID first." });
    await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    // The new one can be taken back. The other one stands in the decision.
    expect((await pageOf(tx, sellerId, homeId))!.ownership.papers).toMatchObject({ address: { removable: false }, photoId: { removable: true } });
    expect(await send(sellerId, homeId)).toMatchObject({ ok: true });
    await approveHome(adminId, await seenAs(tx, homeId));
    expect(await kindOf(tx, sellerId, homeId)).toBe("READY");
    // Nothing that is sent afterwards touches the approval.
    expect(await send(sellerId, homeId)).toMatchObject({ code: "CONFLICT" });
    const user = (await sessionUser(tx, sellerId))!;
    expect(await refusal(tx, () => startUpload(user, { id: crypto.randomUUID(), name: "a.pdf", purpose: { evidence: "GOVERNMENT_ID", homeId, kind: "OWNERSHIP", version: 1 }, size: 9, type: "application/pdf" }))).toMatchObject({ code: "CONFLICT" });
  }));

  it("is for the owner, for the address they see", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await draft(tx, sellerId);
    await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF");
    expect(await send(await seller(tx), homeId)).toMatchObject({ code: "NOT_FOUND" });
    // Another address takes the papers with it, before and after they were sent. The seller's word is for one address only.
    const move = (street: string, version: number) => as(sellerId, () => changeAddress(null, form({ homeId, street, version, zip: "91104" })));
    expect(await move("1202 Oak St", 1)).toMatchObject({ data: { ask: null } });
    expect(await send(sellerId, homeId)).toMatchObject({ code: "HOME_CHANGED" });
    expect(await send(sellerId, homeId, { version: 2 })).toMatchObject({ ok: true });
    expect(await move("1204 Oak St", 2)).toMatchObject({ data: { ask: null, review: true } });
    expect((await pageOf(tx, sellerId, homeId))!.ownership).toMatchObject({ papers: { address: { state: "PENDING" }, photoId: { state: "PENDING" } }, review: "NOT_SUBMITTED" });
    expect(await tx.sellerProperty.findUnique({ where: { id: homeId } })).toMatchObject({ authorityAttestedAt: null });
    expect(await send(sellerId, homeId, { version: 3 })).toMatchObject({ ok: true });
  }));
});

describe("a paper", () => {
  it("can be taken back with its file until it was sent for review", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await draft(tx, sellerId);
    const paper = await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF");
    const { storageBucket, storagePath } = await tx.verificationDocument.findUniqueOrThrow({ where: { id: paper } });
    await fakeStorage.storeFile(storageBucket, storagePath, new Uint8Array([1]));
    const take = (who: string, documentId = paper) => as(who, () => removePaper(null, form({ documentId, homeId, version: 1 })));
    expect(await take(await seller(tx))).toMatchObject({ code: "NOT_FOUND" });
    await send(sellerId, homeId);
    expect(await take(sellerId)).toMatchObject({ code: "CONFLICT", message: "Your papers are being reviewed. You can replace one, but not remove it." });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id: homeId } });
    // The second one because the answer got lost.
    for (let sent = 0; sent < 2; sent += 1) expect(await take(sellerId)).toEqual({ ok: true });
    expect((await pageOf(tx, sellerId, homeId))!.ownership).toMatchObject({ papers: { photoId: null }, toSend: { address: false, photoId: true } });
    await tx.uploadSession.update({ data: { expiresAt: new Date(Date.now() - 60_000) }, where: { id: paper } });
    await jobs.find(({ name }) => name === "Clear unfinished uploads")!.run({ deadline: Date.now() + 20_000, now: new Date() });
    expect(await fakeStorage.readFile(storageBucket, storagePath)).toBeNull();
  }));

  it("that somebody has decided on stays", () => undone(async (tx) => {
    const [sellerId, adminId] = [await seller(tx), await admin(tx)];
    const homeId = await draft(tx, sellerId);
    const papers = [await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID"), await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF")];
    await send(sellerId, homeId);
    await rejectHome(adminId, { ...await seenAs(tx, homeId), reason: "ID_INVALID" });
    for (const documentId of papers) expect(await as(sellerId, () => removePaper(null, form({ documentId, homeId, version: 1 })))).toMatchObject({ code: "CONFLICT", message: "This paper belongs to a review, so it can't be removed." });
    expect(await tx.verificationDocument.count({ where: { propertyId: homeId } })).toBe(2);
  }));
});

describe("an ID from another home", () => {
  it("is used again with one press, as a paper of its own", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const [first, second] = [await draft(tx, sellerId), await draft(tx, sellerId, { addressLine1: "7 Elm St" })];
    const own = { homeId: second, version: 1 };
    expect((await pageOf(tx, sellerId, second))!.ownership.knownId).toBeNull();
    expect(await as(sellerId, () => reusePhotoId(null, form(own)))).toMatchObject({ code: "NOT_FOUND", message: "Your other ID is no longer there. Upload it again." });
    const paper = await homePaper(tx, { homeId: first, sellerId }, "GOVERNMENT_ID");
    const { storageBucket, storagePath } = await tx.verificationDocument.findUniqueOrThrow({ where: { id: paper } });
    // The file is gone: say so, and leave nothing behind.
    expect(await as(sellerId, () => reusePhotoId(null, form(own)))).toMatchObject({ code: "NOT_FOUND" });
    await fakeStorage.storeFile(storageBucket, storagePath, new Uint8Array([1]));
    expect((await pageOf(tx, sellerId, second))!.ownership.knownId).toBe("1200 Oak St");
    expect(await as(sellerId, () => reusePhotoId(null, form(own)))).toEqual({ ok: true });
    const page = (await pageOf(tx, sellerId, second))!;
    expect(page.ownership.papers.photoId).toMatchObject({ state: "PENDING" });
    expect(page.ownership.papers.photoId!.id).not.toBe(paper);
    expect(filesOf(second)).toHaveLength(1);
    // The attempt before it left nothing that nobody would ever remove.
    expect(await tx.uploadSession.findMany({ orderBy: { status: "asc" }, select: { status: true }, where: { propertyId: second } })).toEqual([{ status: "PENDING" }, { status: "FINALIZED" }]);
    expect(await kindOf(tx, sellerId, second)).toBe("NEEDS_PROOF");
    // The other home keeps its own.
    expect((await pageOf(tx, sellerId, first))!.ownership.papers.photoId).toMatchObject({ id: paper });
  }));

  it("is not one that was refused, nor somebody else's", () => undone(async (tx) => {
    const [sellerId, other] = [await seller(tx), await seller(tx)];
    const homeId = await draft(tx, sellerId);
    await homePaper(tx, { homeId: await draft(tx, sellerId, { addressLine1: "7 Elm St" }), sellerId }, "GOVERNMENT_ID", { status: "REJECTED" });
    await homePaper(tx, { homeId: await draft(tx, other), sellerId: other }, "GOVERNMENT_ID", { status: "APPROVED" });
    expect((await pageOf(tx, sellerId, homeId))!.ownership.knownId).toBeNull();
  }));
});

describe("testing mode", () => {
  it("opens an admin's own home without papers, always marked as a test", () => undone(async (tx) => {
    const team = await person(tx, ["ADMIN", "SELLER"]);
    await tx.sellerAccess.upsert({ create: { status: "APPROVED", userId: team }, update: { status: "APPROVED" }, where: { userId: team } });
    const homeId = await draft(tx, team);
    const test = (who: string) => as(who, () => testOwnHome(null, form({ homeId, version: 1 })));
    expect((await pageOf(tx, team, homeId))!.testing).toBe(false);
    expect(await test(team)).toMatchObject({ code: "NOT_FOUND" });
    testingOn();
    expect((await pageOf(tx, team, homeId))!.testing).toBe(true);
    // An admin opens other people's homes in the admin pages, not here, and a seller none at all.
    expect(await test(await person(tx, ["ADMIN", "SELLER"]))).toMatchObject({ code: "NOT_FOUND" });
    expect(await test(await seller(tx))).toMatchObject({ code: "NOT_FOUND" });
    for (let sent = 0; sent < 2; sent += 1) expect(await test(team)).toMatchObject({ ok: true });
    const page = (await pageOf(tx, team, homeId))!;
    expect([page.status, page.facts.isTest]).toEqual([{ kind: "READY", test: true }, true]);
  }));
});

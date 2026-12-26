import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { as, form, home, refusal, seller, sessionUser, undone } from "../test/database";
import { jobs } from "../uploads/jobs";
import { filesOf } from "../uploads/storage.test-helper";
import { captionPhoto, deletePhotos, orderPhotos, returnPhotos } from "./actions";
import { homePage } from "./page";

vi.mock("../uploads/storage", async () => (await import("../uploads/storage.test-helper")).fakeStorage);

async function homeWithPhotos(tx: Tx, count: number) {
  const sellerId = await seller(tx);
  const homeId = await home(tx, sellerId);
  const ids: string[] = Array.from({ length: count }, () => randomUUID());
  await tx.propertyImage.createMany({ data: ids.map((id, sortOrder) => ({ id, propertyId: homeId, propertyIdentityVersion: 1, sortOrder, storagePath: `${homeId}/${id}`, widths: [320] })) });
  const own = { homeId, version: 1 };
  const shown = async () => (await homePage((await sessionUser(tx, sellerId))!, homeId))!.photos.map(({ id }) => ids.indexOf(id));
  return { homeId, ids, own, sellerId, shown };
}

describe("the photos of a home", () => {
  it("take the order the seller gives them, also when another device added one meanwhile", () => undone(async (tx) => {
    const { ids, own, sellerId, shown } = await homeWithPhotos(tx, 4);
    expect(await as(sellerId, () => orderPhotos(null, form({ ...own, photoIds: [ids[2]!, ids[0]!, "gone", ids[2]!, ids[1]!] })))).toEqual({ ok: true });
    expect(await shown()).toEqual([2, 0, 1, 3]);
  }));

  it("keep one line as a caption, or none", () => undone(async (tx) => {
    const { ids, own, sellerId } = await homeWithPhotos(tx, 1);
    const say = async (caption: string) => {
      await as(sellerId, () => captionPhoto(null, form({ ...own, caption, photoId: ids[0]! })));
      return (await tx.propertyImage.findUniqueOrThrow({ where: { id: ids[0]! } })).caption;
    };
    expect(await say(" Kitchen,\n  new in 2024 ")).toBe("Kitchen, new in 2024");
    expect(await say("  ")).toBeNull();
  }));

  it("are news for buyers when they are others, or say something else", () => undone(async (tx) => {
    const { homeId, ids, own, sellerId } = await homeWithPhotos(tx, 3);
    const LONG_AGO = new Date("2026-01-05T18:00:00Z");
    const isNews = async (save: () => Promise<unknown>) => {
      await tx.sellerProperty.update({ data: { changedAt: LONG_AGO }, where: { id: homeId } });
      expect(await as(sellerId, save)).toMatchObject({ ok: true });
      return (await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).changedAt > LONG_AGO;
    };
    const order = (...photos: number[]) => () => orderPhotos(null, form({ ...own, photoIds: photos.map((index) => ids[index]!) }));
    const say = (caption: string) => () => captionPhoto(null, form({ ...own, caption, photoId: ids[0]! }));
    const some = { ...own, photoIds: ids[2]! };
    expect([await isNews(order(0, 1, 2)), await isNews(order(1, 0, 2))]).toEqual([false, true]);
    expect([await isNews(say("Kitchen")), await isNews(say("Kitchen")), await isNews(say(""))]).toEqual([true, false, true]);
    expect([await isNews(() => deletePhotos(null, form(some))), await isNews(() => deletePhotos(null, form(some)))]).toEqual([true, false]);
    expect([await isNews(() => returnPhotos(null, form(some))), await isNews(() => returnPhotos(null, form(some)))]).toEqual([true, false]);
  }));

  it("disappear at once when they are deleted, and come back as they were", () => undone(async (tx) => {
    const { ids, own, sellerId, shown } = await homeWithPhotos(tx, 3);
    await as(sellerId, async () => {
      await captionPhoto(null, form({ ...own, caption: "Garden", photoId: ids[1]! }));
      // Each arrives twice, as after a lost answer.
      for (let sent = 0; sent < 2; sent += 1) expect(await deletePhotos(null, form({ ...own, photoIds: ids[1]! }))).toEqual({ ok: true });
      expect(await shown()).toEqual([0, 2]);
      expect(await captionPhoto(null, form({ ...own, caption: "Patio", photoId: ids[1]! }))).toMatchObject({ code: "CONFLICT" });
      for (let sent = 0; sent < 2; sent += 1) expect(await returnPhotos(null, form({ ...own, photoIds: ids[1]! }))).toEqual({ ok: true });
    });
    expect(await shown()).toEqual([0, 1, 2]);
    expect(await tx.propertyImage.findUnique({ where: { id: ids[1]! } })).toMatchObject({ caption: "Garden", widths: [320] });
  }));

  it("are gone for good after an hour, with their files", () => undone(async (tx) => {
    const { homeId, ids, own, sellerId } = await homeWithPhotos(tx, 2);
    const { fakeStorage } = await import("../uploads/storage.test-helper");
    await fakeStorage.storeFile("property-images", `${homeId}/${ids[0]}/320.webp`, new Uint8Array([1]));
    await as(sellerId, () => deletePhotos(null, form({ ...own, photoIds: ids[0]! })));
    const clean = () => jobs.find(({ name }) => name === "Clear unfinished uploads")!.run({ deadline: Date.now() + 20_000, now: new Date() });
    await clean();
    expect(filesOf(ids[0]!)).toEqual(["320.webp"]);
    await tx.uploadSession.update({ data: { expiresAt: new Date(Date.now() - 1_000) }, where: { id: ids[0]! } });
    expect(await as(sellerId, () => returnPhotos(null, form({ ...own, photoIds: ids[0]! })))).toMatchObject({ code: "CONFLICT" });
    await clean();
    expect(filesOf(ids[0]!)).toEqual([]);
    expect((await tx.propertyImage.findMany({ where: { propertyId: homeId } })).map(({ id }) => id)).toEqual([ids[1]]);
  }));

  it("belong to their owner alone, and to the address they show", () => undone(async (tx) => {
    const { homeId, ids, own, sellerId, shown } = await homeWithPhotos(tx, 2);
    const stranger = await seller(tx);
    const attempts = [
      () => orderPhotos(null, form({ ...own, photoIds: [ids[1]!, ids[0]!] })), () => captionPhoto(null, form({ ...own, caption: "Mine", photoId: ids[0]! })),
      () => deletePhotos(null, form({ ...own, photoIds: ids[0]! })), () => returnPhotos(null, form({ ...own, photoIds: ids[0]! })),
    ];
    for (const attempt of attempts) expect(await as(stranger, attempt)).toMatchObject({ code: "NOT_FOUND" });
    // Somebody who names their own home cannot reach the photos of another one.
    const theirs = await home(tx, stranger);
    await as(stranger, () => deletePhotos(null, form({ homeId: theirs, photoIds: ids[0]!, version: 1 })));
    expect(await as(stranger, () => returnPhotos(null, form({ homeId: theirs, photoIds: ids[0]!, version: 1 })))).toMatchObject({ code: "CONFLICT" });
    expect(await shown()).toEqual([0, 1]);
    await tx.sellerProperty.update({ data: { addressLine1: "9 New St" }, where: { id: homeId } });
    for (const attempt of attempts) expect(await as(sellerId, attempt)).toMatchObject({ code: "HOME_CHANGED" });
  }));

  it("stay at fifty when a deleted one comes back", () => undone(async (tx) => {
    const { homeId, ids, own, sellerId } = await homeWithPhotos(tx, 50);
    await as(sellerId, () => deletePhotos(null, form({ ...own, photoIds: ids[0]! })));
    await tx.propertyImage.create({ data: { propertyId: homeId, propertyIdentityVersion: 1, sortOrder: 60, storagePath: `${homeId}/new` } });
    expect(await as(sellerId, () => returnPhotos(null, form({ ...own, photoIds: ids[0]! })))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("50 photos") });
    expect(await refusal(tx, () => tx.propertyImage.create({ data: { id: ids[0]!, propertyId: homeId, propertyIdentityVersion: 1, storagePath: "x" } }))).toBeTruthy();
  }));
});

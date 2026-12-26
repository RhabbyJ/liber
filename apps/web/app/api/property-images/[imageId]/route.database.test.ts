import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { Tx } from "../../../../server/core/db";
import { endDeals } from "../../../../server/deals/deals";
import { as, buyer, home, invite, person, seller, undone } from "../../../../server/test/database";
import { fakeStorage } from "../../../../server/uploads/storage.test-helper";
import { GET } from "./route";

vi.mock("../../../../server/uploads/storage", async () => (await import("../../../../server/uploads/storage.test-helper")).fakeStorage);

const camera = () => sharp({ create: { background: "#7a9", channels: 3, height: 60, width: 90 } })
  .withExif({ IFD0: { Make: "Camera" }, IFD3: { GPSLatitude: "34/1 8/1 0/1", GPSLatitudeRef: "N" } }).jpeg().toBuffer();

async function homeWithPhoto(tx: Tx, widths: number[]) {
  const ownerId = await seller(tx);
  const homeId = await home(tx, ownerId);
  const id = randomUUID();
  await tx.propertyImage.create({ data: { id, propertyId: homeId, propertyIdentityVersion: 1, sortOrder: 0, storagePath: `${homeId}/${id}`, widths } });
  return { homeId, id, ownerId };
}

const ask = (userId: string, id: string, w = 320) => as(userId, () =>
  GET(new NextRequest(`http://localhost:3004/api/property-images/${id}?w=${w}`), { params: Promise.resolve({ imageId: id }) }));

describe("a photo of a private home", () => {
  it("is for its owner, for admins, and for the buyer it was shown to until the seller takes it back", () => undone(async (tx) => {
    const { homeId, id, ownerId } = await homeWithPhoto(tx, [320]);
    await fakeStorage.storeFile("property-images", `${homeId}/${id}/320.webp`, new Uint8Array([1, 2, 3]));
    const [asked, stranger, admin] = [await buyer(tx), await buyer(tx), await person(tx, ["ADMIN"], "Alex Admin")];
    const statuses = async () => {
      const answers: Record<string, number> = {};
      for (const [who, userId] of Object.entries({ admin, asked: asked.userId, owner: ownerId, stranger: stranger.userId })) answers[who] = (await ask(userId, id)).status;
      return answers;
    };

    expect(await statuses()).toEqual({ admin: 200, asked: 404, owner: 200, stranger: 404 });
    const { inviteId } = await invite(tx, { profileId: asked.profileId, propertyId: homeId, sellerId: ownerId });
    expect(await statuses()).toEqual({ admin: 200, asked: 200, owner: 200, stranger: 404 });
    await endDeals(tx, { actorId: ownerId, inviteIds: [inviteId], reason: "WITHDRAWN" });
    expect(await statuses()).toEqual({ admin: 200, asked: 404, owner: 200, stranger: 404 });
  }));

  it("never says where it was taken, also when it was kept as it came from the camera", () => undone(async (tx) => {
    const { homeId, id, ownerId } = await homeWithPhoto(tx, []);
    const original = await camera();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    await fakeStorage.storeFile("property-images", `${homeId}/${id}`, new Uint8Array(original));
    const answer = await ask(ownerId, id, 64);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    const shown = await sharp(await answer.arrayBuffer()).metadata();
    expect(shown).toMatchObject({ format: "webp", width: 64 });
    expect(shown.exif).toBeUndefined();
  }));
});

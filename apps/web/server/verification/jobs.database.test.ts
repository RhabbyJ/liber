import { describe, expect, it } from "vitest";
import { date } from "../../lib/format";
import { buyerPaper, told } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { buyer, person, undone } from "../test/database";
import { addRequests, endExpiredBadges, remindOfBadges } from "./jobs";

const DAY = 86_400_000;
const soon = () => Date.now() + 10_000;
const badge = async (tx: Tx, buyerProfileId: string, days: number, data: Record<string, unknown> = {}) =>
  (await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId, expiresAt: new Date(Date.now() + days * DAY), ...data }, select: { id: true } })).id;

describe("badges that run out", () => {
  it("end once, and the buyer hears until when they counted", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const [over, fine] = [await badge(tx, maya.profileId, -0.01), await badge(tx, maya.profileId, 30, { badgeType: "VERIFIED_FUNDS" })];
    expect(await endExpiredBadges(soon())).toBeGreaterThanOrEqual(1);
    expect(await tx.buyerBadge.findUniqueOrThrow({ where: { id: over } })).toMatchObject({ endedAt: expect.any(Date), status: "EXPIRED" });
    expect(await tx.buyerBadge.findUniqueOrThrow({ where: { id: fine } })).toMatchObject({ endedAt: null, status: "ACTIVE" });
    expect(await told(tx, maya.userId)).toMatchObject([{ body: expect.stringMatching(/^It counted until \w+\s\d+,\s\d{4}\. Upload a current document to get it back\.$/), title: "Pre-approved: your badge has ended" }]);
    expect(await endExpiredBadges(soon())).toBe(0);
  }));

  it("end quietly when they were only for testing", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const test = await badge(tx, maya.profileId, -0.01, { isTest: true });
    await endExpiredBadges(soon());
    expect(await tx.buyerBadge.findUniqueOrThrow({ where: { id: test } })).toMatchObject({ status: "EXPIRED" });
    expect(await told(tx, maya.userId)).toEqual([]);
  }));

  it("are announced 14 and 3 days before, once each time", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const id = await badge(tx, maya.profileId, 13.9);
    // It stays in the list for days, so it names the day and not how far away that was.
    const title = (days: number) => `Pre-approved: your badge expires on ${date(new Date(Date.now() + days * DAY))}`;
    await remindOfBadges(soon());
    await remindOfBadges(soon());
    expect(await told(tx, maya.userId)).toMatchObject([{ href: "/buyer/badges#pre-approval", title: title(13.9) }]);
    await tx.buyerBadge.update({ data: { expiresAt: new Date(Date.now() + 8 * DAY) }, where: { id } });
    await remindOfBadges(soon());
    expect(await told(tx, maya.userId)).toHaveLength(1);
    await tx.buyerBadge.update({ data: { expiresAt: new Date(Date.now() + 2.5 * DAY) }, where: { id } });
    await remindOfBadges(soon());
    expect((await told(tx, maya.userId)).map((one) => one.title)).toEqual([title(2.5)]); // instead of the first one, which nobody has read
  }));

  it("are not announced to somebody who has already sent a new paper of that kind", () => undone(async (tx) => {
    const [maya, ben, zoe] = [await buyer(tx), await buyer(tx, "Ben Okafor"), await buyer(tx, "Zoe Lin")];
    for (const { profileId } of [maya, ben]) await badge(tx, profileId, 13.9);
    await badge(tx, zoe.profileId, 13.9, { isTest: true });
    await buyerPaper(tx, maya);
    await buyerPaper(tx, ben, { type: "VERIFIED_FUNDS" });
    await remindOfBadges(soon());
    expect([await told(tx, maya.userId), await told(tx, ben.userId), await told(tx, zoe.userId)].map((notices) => notices.length)).toEqual([0, 1, 0]);
  }));
});

it("the request of a seller that has none is written down once their address is confirmed", () => undone(async (tx) => {
  const [id, unconfirmed, maya] = [await person(tx, ["SELLER"]), await person(tx, ["SELLER"]), await person(tx, ["BUYER"])];
  await tx.sellerAccess.deleteMany({ where: { userId: { in: [id, unconfirmed] } } });
  await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = now() WHERE id = ${id}::uuid`;
  expect(await addRequests()).toBeGreaterThanOrEqual(1);
  expect(await tx.sellerAccess.findUnique({ where: { userId: id } })).toMatchObject({ status: "PENDING" });
  expect(await tx.sellerAccess.findMany({ where: { userId: { in: [maya, unconfirmed] } } })).toEqual([]);
  expect(await addRequests()).toBe(0);
}));

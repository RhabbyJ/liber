import { describe, expect, it, vi } from "vitest";
import { told } from "../admin/fixtures.test-helper";
import { date, plainSpaces } from "../../lib/format";
import type { Tx } from "../core/db";
import { clearOld } from "../jobs/clear";
import { buyer, home, invite, seller, undone } from "../test/database";
import { askAbsent, cheerQuiet, pauseAbsent, remindUnfinished, tellOffline } from "./jobs";

const DAY = 86_400_000;
const soon = () => Date.now() + 10_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const profileOf = (tx: Tx, id: string) => tx.buyerProfile.findUniqueOrThrow({ where: { id } });
const titles = async (tx: Tx, userId: string) => (await told(tx, userId)).map(({ title }) => title);
const wordsOf = async (tx: Tx, userId: string) =>
  (await tx.emailOutbox.findMany({ orderBy: { createdAt: "asc" }, where: { userId } })).map(({ data }) => (data as { text: string }).text);

/** A published buyer who was last here so many days ago. The last answer can be older than that. */
async function absent(tx: Tx, days: number, profile: Parameters<typeof buyer>[2] = {}) {
  const maya = await buyer(tx, "Maya Rivera", { lastRefreshedAt: daysAgo(days + 5), ...profile });
  await tx.user.update({ data: { lastActiveAt: daysAgo(days) }, where: { id: maya.userId } });
  return maya;
}
/** What became of the mails that wait for them. */
const mailed = (tx: Tx, userId: string, status: "CANCELLED" | "FAILED" | "SENT") => tx.emailOutbox.updateMany({ data: { status }, where: { status: "PENDING", userId } });
/** Lets days pass for somebody who does nothing. The clock stands still, so all that was before lies further back, also the day in a key. */
async function wait(tx: Tx, { profileId, userId }: { profileId: string; userId: string }, days: number) {
  const { lastActiveAt } = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  const { lastRefreshedAt } = await profileOf(tx, profileId);
  const back = (at: Date) => new Date(at.getTime() - days * DAY);
  await tx.user.update({ data: { lastActiveAt: lastActiveAt && back(lastActiveAt) }, where: { id: userId } });
  await tx.buyerProfile.update({ data: { lastRefreshedAt: back(lastRefreshedAt) }, where: { id: profileId } });
  const earlier = (key: string) => key.replace(/\w+\s\d+,\s\d+$/, (day) => date(back(new Date(`${plainSpaces(day)} 12:00`))));
  for (const { createdAt, eventKey, id } of await tx.notification.findMany({ where: { userId } })) {
    await tx.notification.update({ data: { createdAt: back(createdAt), eventKey: eventKey && earlier(eventKey) }, where: { id } });
  }
  for (const { createdAt, id, idempotencyKey } of await tx.emailOutbox.findMany({ where: { userId } })) {
    await tx.emailOutbox.update({ data: { createdAt: back(createdAt), idempotencyKey: earlier(idempotencyKey) }, where: { id } });
  }
}

const QUESTION = "Are you still looking for a home?";
const PAUSED = "Your profile is paused";

describe("a buyer who stays away", () => {
  it("is asked once in a month without a visit, with the day on which the profile is paused", () => undone(async (tx) => {
    const [maya, lately] = [await absent(tx, 30.1), await absent(tx, 29.9)];
    await askAbsent(soon());
    await askAbsent(soon());
    expect(await titles(tx, maya.userId)).toEqual([QUESTION]);
    expect(await wordsOf(tx, maya.userId)).toEqual([`You were last on LiberDoor on ${date(daysAgo(30.1))}. If you don't come back by ${date(daysAgo(-30))}, sellers can no longer find you.`]);
    expect(await titles(tx, lately.userId)).toEqual([]);
  }));

  it("is paused when the day that was named is over, and not before", () => undone(async (tx) => {
    const maya = await absent(tx, 31);
    await askAbsent(soon());
    await mailed(tx, maya.userId, "SENT");
    await wait(tx, maya, 30.5);
    await clearOld(soon()); // must not take away what says that they were asked
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ pausedAt: null, status: "ACTIVE" });
    await wait(tx, maya, 0.6);
    await pauseAbsent(soon());
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ pausedAt: expect.any(Date), status: "PAUSED" });
    expect(await titles(tx, maya.userId)).toEqual(expect.arrayContaining([PAUSED]));
    expect((await titles(tx, maya.userId)).filter((title) => title === PAUSED)).toHaveLength(1);
  }));

  it("is never paused without having been asked, however long ago the last visit was", () => undone(async (tx) => {
    const maya = await absent(tx, 400);
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ status: "ACTIVE" });
    await askAbsent(soon());
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ status: "ACTIVE" });
  }));

  it.each(["CANCELLED", "FAILED", "PENDING"] as const)("is not paused when the mail is %s, however long ago they were asked", (status) => undone(async (tx) => {
    const maya = await absent(tx, 31);
    await askAbsent(soon());
    if (status !== "PENDING") await mailed(tx, maya.userId, status);
    await wait(tx, maya, 40);
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ pausedAt: null, status: "ACTIVE" });
  }));

  it("is asked again a week after a mail that did not go out, and paused by the day the next one names", () => undone(async (tx) => {
    const maya = await absent(tx, 31);
    await askAbsent(soon());
    await mailed(tx, maya.userId, "FAILED");
    await wait(tx, maya, 6);
    await askAbsent(soon());
    expect(await wordsOf(tx, maya.userId)).toHaveLength(1);
    await wait(tx, maya, 2);
    await askAbsent(soon());
    expect((await wordsOf(tx, maya.userId))[1]).toContain(`If you don't come back by ${date(daysAgo(-30))}`);
    expect(await titles(tx, maya.userId)).toEqual([QUESTION]);
    await mailed(tx, maya.userId, "SENT");
    await wait(tx, maya, 30);
    await askAbsent(soon());
    await pauseAbsent(soon());
    expect([(await profileOf(tx, maya.profileId)).status, (await wordsOf(tx, maya.userId)).length]).toEqual(["ACTIVE", 2]);
    await wait(tx, maya, 2);
    await pauseAbsent(soon());
    expect(await profileOf(tx, maya.profileId)).toMatchObject({ status: "PAUSED" });
  }));

  it("is not asked while LiberDoor cannot send mail, so nobody is paused who could not know", () => undone(async (tx) => {
    const maya = await absent(tx, 31);
    for (const name of ["RESEND_API_KEY", "RESEND_FROM_EMAIL"]) vi.stubEnv(name, "");
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(await askAbsent(soon())).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await titles(tx, maya.userId)).toEqual([]);
  }));

  it("is not paused after a visit, and asked again when the next absence is a month long", () => undone(async (tx) => {
    const maya = await absent(tx, 31);
    await askAbsent(soon());
    await wait(tx, maya, 10);
    await tx.user.update({ data: { lastActiveAt: new Date() }, where: { id: maya.userId } });
    await wait(tx, maya, 29);
    await askAbsent(soon());
    await pauseAbsent(soon());
    expect([(await profileOf(tx, maya.profileId)).status, await wordsOf(tx, maya.userId)]).toEqual(["ACTIVE", [expect.any(String)]]);
    await wait(tx, maya, 3);
    await askAbsent(soon());
    await pauseAbsent(soon());
    expect([(await profileOf(tx, maya.profileId)).status, await wordsOf(tx, maya.userId)]).toEqual(["ACTIVE", [expect.any(String), expect.any(String)]]);
  }));

  it("is left alone when sellers cannot find the profile anyway, or when the account only shows the site", () => undone(async (tx) => {
    const [paused, hidden, suspended, shown] = [
      await absent(tx, 40, { pausedAt: daysAgo(35), status: "PAUSED" }), await absent(tx, 40, { hiddenAt: daysAgo(35), hiddenReason: "x" }), await absent(tx, 40), await absent(tx, 40),
    ];
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: suspended.userId } });
    await tx.user.update({ data: { email: `${shown.userId}@example.com` }, where: { id: shown.userId } });
    await askAbsent(soon());
    for (const { userId } of [paused, hidden, suspended, shown]) expect(await titles(tx, userId)).toEqual([]);
  }));
});

describe("a profile that was begun and not published", () => {
  const begun = (tx: Tx, days: number, profile: Parameters<typeof buyer>[2] = {}) =>
    buyer(tx, "Maya Rivera", { createdAt: daysAgo(days), lastRefreshedAt: daysAgo(days), publishedAt: null, status: "DRAFT", ...profile });

  it("is brought up once, a day after the last answer, with what is still missing", () => undone(async (tx) => {
    const [ready, short, today] = [await begun(tx, 1.1), await begun(tx, 1.1, { budgetMax: null, homeTypes: [] }), await begun(tx, 0.9)];
    await remindUnfinished(soon());
    expect(await told(tx, ready.userId)).toMatchObject([{ body: "Everything needed is there. Publish it when you're ready.", title: "Your profile isn't published yet" }]);
    expect(await told(tx, short.userId)).toMatchObject([{ body: "Still missing: the kind of home and your highest price." }]);
    expect(await told(tx, today.userId)).toEqual([]);
    // Another answer, another day: once was enough.
    await tx.buyerProfile.update({ data: { lastRefreshedAt: daysAgo(1.05) }, where: { id: ready.profileId } });
    await remindUnfinished(soon());
    expect(await told(tx, ready.userId)).toHaveLength(1);
  }));

  it("still misses the ID check where that is asked for", () => undone(async (tx) => {
    vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
    try {
      const { userId } = await begun(tx, 1.1);
      await remindUnfinished(soon());
      expect(await told(tx, userId)).toMatchObject([{ body: "Still missing: your ID check." }]);
    } finally {
      vi.unstubAllEnvs();
    }
  }));

  it("is not brought up when it was online before, or was left long ago", () => undone(async (tx) => {
    const [before, old] = [await begun(tx, 2, { publishedAt: daysAgo(2) }), await begun(tx, 9)];
    await remindUnfinished(soon());
    expect([await titles(tx, before.userId), await titles(tx, old.userId)]).toEqual([[], []]);
  }));
});

describe("a published buyer whom nobody invites", () => {
  it("hears once, after two weeks, how many sellers have looked and what helps", () => undone(async (tx) => {
    const [maya, lately] = [await buyer(tx, "Maya Rivera", { publishedAt: daysAgo(14.1) }), await buyer(tx, "Omar Ruiz", { publishedAt: daysAgo(13.9) })];
    for (let again = 0; again < 2; again += 1) await cheerQuiet(soon());
    expect(await told(tx, maya.userId)).toMatchObject([{ body: "Another place shows it to more of them.", title: "No seller has opened your profile yet" }]);
    expect(await titles(tx, lately.userId)).toEqual([]);
    expect(await wordsOf(tx, maya.userId)).toEqual([]);

    const looked = await buyer(tx, "Lena Park", { publishedAt: daysAgo(20) });
    for (let number = 0; number < 2; number += 1) await tx.sellerBuyerMark.create({ data: { buyerProfileId: looked.profileId, lastViewedAt: daysAgo(3), sellerId: await seller(tx) } });
    await cheerQuiet(soon());
    expect(await titles(tx, looked.userId)).toEqual(["2 sellers have opened your profile so far"]);
  }), 30_000);

  it("is left alone with an invite of the last two weeks or one that goes on, or when nobody finds the profile", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const quiet = (more: Parameters<typeof buyer>[2] = {}) => buyer(tx, "Maya Rivera", { publishedAt: daysAgo(20), ...more });
    const [invited, paused, hidden] = [await quiet(), await quiet({ pausedAt: daysAgo(1), status: "PAUSED" }), await quiet({ hiddenAt: daysAgo(1), hiddenReason: "x" })];
    await invite(tx, { profileId: invited.profileId, propertyId: await home(tx, sellerId), sellerId });
    const before = await titles(tx, invited.userId);
    await cheerQuiet(soon());
    expect([await titles(tx, invited.userId), await titles(tx, paused.userId), await titles(tx, hidden.userId)]).toEqual([before, [], []]);
  }), 30_000);
});

describe("a buyer whose last place is closed", () => {
  it("hears at once that sellers no longer find them, by mail too, and again only when it happens again", () => undone(async (tx) => {
    const area = await tx.serviceArea.findFirstOrThrow({ where: { slug: "pasadena" } });
    const [maya, other] = [await buyer(tx), await buyer(tx, "Omar Ruiz")];
    const elsewhere = await tx.serviceArea.findFirstOrThrow({ where: { active: true, slug: "burbank" } });
    await tx.buyerDesiredServiceArea.create({ data: { buyerProfileId: other.profileId, position: 1, serviceAreaId: elsewhere.id } });
    await tellOffline(soon());
    expect(await titles(tx, maya.userId)).toEqual([]);
    await tx.serviceArea.update({ data: { active: false }, where: { id: area.id } });
    expect((await profileOf(tx, maya.profileId)).status).toBe("DRAFT");
    for (let again = 0; again < 2; again += 1) await tellOffline(soon());
    expect(await told(tx, maya.userId)).toMatchObject([{ body: `LiberDoor no longer covers ${area.label}. Choose another place and publish again.`, title: "Sellers can't find you right now" }]);
    expect(await wordsOf(tx, maya.userId)).toHaveLength(1);
    expect(await titles(tx, other.userId)).toEqual([]);
  }), 30_000);
});

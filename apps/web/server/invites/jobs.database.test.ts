import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, dealState, findMyDeal, lockMyDeal } from "../deals/deals";
import { as, buyer, form, home, invite, seller, undone, waitingDeal } from "../test/database";
import { remindInvite } from "./actions";
import { jobs } from "./jobs";
import { reminderOf } from "./remind";

afterEach(() => { vi.unstubAllEnvs(); });

const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, select: { title: true }, where: { userId } })).map(({ title }) => title);
const run = (name: string, deadline = Date.now() + 20_000) => jobs.find((job) => job.name === name)!.run({ deadline, now: new Date() });
/** An unanswered invite that has this many minutes left of its 48 hours. */
async function withMinutesLeft(tx: Tx, minutes: number) {
  const deal = await waitingDeal(tx);
  await tx.$executeRaw`
    UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) + make_interval(mins => ${minutes}::integer), "sentAt" = timezone('utc', now()) + make_interval(mins => ${minutes - 48 * 60}::integer)
    WHERE id = ${deal.inviteId}`;
  return deal;
}

describe("invites nobody answered", () => {
  it("end after their 48 hours, both people are told once, and answered ones stay", () => undone(async (tx) => {
    const late = await withMinutesLeft(tx, -1);
    const waiting = await withMinutesLeft(tx, 1);
    const answered = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, answered.buyerId, answered));
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 day' WHERE id = ${answered.inviteId}`;

    expect((await run("Expire invites")).expired).toBeGreaterThanOrEqual(1);
    await run("Expire invites");
    expect(await tx.invite.findUnique({ select: { endedByUserId: true, endReason: true }, where: { id: late.inviteId } })).toEqual({ endedByUserId: null, endReason: "EXPIRED" });
    expect(await told(tx, late.sellerId)).toEqual(["Your invite to Maya R. expired"]);
    expect(await told(tx, late.buyerId)).toEqual([expect.stringMatching(/^The invite for .+ expired$/)]);
    expect((await findMyDeal(tx, waiting.buyerId, waiting)).phase).toBe("WAITING");
    expect((await findMyDeal(tx, answered.buyerId, answered)).phase).toBe("OPEN");
  }));

  it("are worked off to the last one, however many there are, unless the time is up", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { profileId } = await buyer(tx);
    for (let count = 0; count < 27; count += 1) await invite(tx, { hours: -1, profileId, propertyId: await home(tx, sellerId), sellerId });
    const left = () => tx.invite.count({ where: { endedAt: null, sellerId } });
    await run("Expire invites", Date.now() - 1);
    expect(await left()).toBe(27);
    expect((await run("Expire invites")).expired).toBeGreaterThanOrEqual(27);
    expect(await left()).toBe(0);
  }));
});

describe("an invite on hold", () => {
  const access = (tx: Tx, userId: string, status: "APPROVED" | "SUSPENDED") => tx.sellerAccess.update({ data: { status }, where: { userId } });
  const hoursLeft = async (tx: Tx, { inviteId }: { inviteId: string }) => {
    const { expiresAt } = await tx.invite.findUniqueOrThrow({ select: { expiresAt: true }, where: { id: inviteId } });
    return Math.round((expiresAt.getTime() - Date.now()) / 360_000) / 10;
  };
  const minutesLater = (tx: Tx, minutes: number, { inviteId }: { inviteId: string }) => tx.$executeRaw`
    UPDATE public."Invite" SET "expiresAt" = "expiresAt" - make_interval(mins => ${minutes}::integer) WHERE id = ${inviteId}`;

  it("does not run out, and once the hold is over the buyer has a day and is reminded of it", () => undone(async (tx) => {
    const [held, early, running] = [await withMinutesLeft(tx, 3), await withMinutesLeft(tx, 30 * 60), await withMinutesLeft(tx, 3 * 60)];
    for (const { sellerId } of [held, early]) await access(tx, sellerId, "SUSPENDED");
    expect((await run("Expire invites")).extended).toBeGreaterThanOrEqual(1);
    expect(await Promise.all([held, early, running].map((deal) => hoursLeft(tx, deal)))).toEqual([25, 30, 3]);
    await run("Remind buyers of invites");
    expect(await told(tx, held.buyerId)).toEqual([]);

    await access(tx, held.sellerId, "APPROVED");
    await minutesLater(tx, 61, held);
    await run("Remind buyers of invites");
    expect(await told(tx, held.buyerId)).toEqual([expect.stringMatching(/^Reply to Nora by \w{3},\s\w{3}\s\d+, \d+:\d\d\s[AP]M\sPT$/)]);
    expect((await findMyDeal(tx, held.buyerId, held)).phase).toBe("WAITING");
  }));

  it("never has less than a day left, however long the hold takes", () => undone(async (tx) => {
    const held = await withMinutesLeft(tx, 24 * 60);
    await access(tx, held.sellerId, "SUSPENDED");
    for (let count = 0; count < 15; count += 1) {
      await run("Expire invites");
      await minutesLater(tx, 5, held);
      expect(await hoursLeft(tx, held)).toBeGreaterThanOrEqual(24);
    }
  }));

  it("has a new end afterwards, and the buyer is reminded of that one too, once", () => undone(async (tx) => {
    const held = await withMinutesLeft(tx, 4 * 60 - 5);
    await run("Remind buyers of invites");
    const before = await told(tx, held.buyerId);
    await access(tx, held.sellerId, "SUSPENDED");
    await run("Expire invites");
    await access(tx, held.sellerId, "APPROVED");
    await minutesLater(tx, 61, held);
    for (let count = 0; count < 2; count += 1) await run("Remind buyers of invites");
    const after = await told(tx, held.buyerId);
    expect([before, after]).toEqual([[expect.stringContaining("Reply to Nora by")], [expect.stringContaining("Reply to Nora by")]]);
    expect(after).not.toEqual(before);
    expect(await tx.emailOutbox.count({ where: { kind: "INVITE_REMINDER", userId: held.buyerId } })).toBe(2);
  }));

  it("ends like any other when its time was over before", () => undone(async (tx) => {
    const late = await withMinutesLeft(tx, -1);
    await access(tx, late.sellerId, "SUSPENDED");
    await run("Expire invites");
    expect((await findMyDeal(tx, late.buyerId, late)).endReason).toBe("EXPIRED");
  }));
});

describe("reminding the buyer", () => {
  it("happens 24 and 4 hours before the end, once each, also when the job was late", () => undone(async (tx) => {
    const day = await withMinutesLeft(tx, 24 * 60 - 5);
    const hours = await withMinutesLeft(tx, 4 * 60 - 5);
    const early = await withMinutesLeft(tx, 25 * 60);
    const late = await withMinutesLeft(tx, 22 * 60);
    const answered = await withMinutesLeft(tx, 24 * 60 - 5);
    await acceptDeal(tx, await lockMyDeal(tx, answered.buyerId, answered));
    const paused = await withMinutesLeft(tx, 24 * 60 - 5);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused.sellerId } });

    expect((await run("Remind buyers of invites")).reminded).toBeGreaterThanOrEqual(2);
    await run("Remind buyers of invites");
    // The words say until when, so two reminders of one invite read alike: only the newest one stays in the bell.
    const reply = expect.stringMatching(/^Reply to Nora by \w{3},\s\w{3}\s\d+, \d+:\d\d\s[AP]M\sPT$/);
    expect(await told(tx, day.buyerId)).toEqual([reply]);
    expect(await told(tx, hours.buyerId)).toEqual([reply]);
    expect(await told(tx, late.buyerId)).toEqual([reply]);
    const mails = () => tx.emailOutbox.findMany({ orderBy: { createdAt: "asc" }, select: { subjectId: true }, where: { kind: "INVITE_REMINDER", userId: day.buyerId } });
    const about = (hours: number) => ({ subjectId: expect.stringMatching(new RegExp(`^${day.inviteId}:${hours}:\\d+$`)) });
    expect(await mails()).toEqual([about(24)]);
    for (const { buyerId } of [early, answered, paused]) expect(await told(tx, buyerId)).toEqual([]);

    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) + interval '235 minutes' WHERE id = ${day.inviteId}`;
    await run("Remind buyers of invites");
    expect(await told(tx, day.buyerId)).toEqual([reply]);
    expect(await mails()).toEqual([about(24), about(4)]);
  }));
});

describe("the seller's own reminder", () => {
  const remind = (who: string, inviteId: string) => as(who, () => remindInvite(null, form({ inviteId })));

  it("is one message, a day after the invite", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await withMinutesLeft(tx, 25 * 60);
    expect(await remind(sellerId, inviteId)).toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/^You can send a reminder from .+\sPT\.$/) });
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - interval '25 hours' WHERE id = ${inviteId}`;
    expect((await reminderOf(tx, [inviteId])).get(inviteId)).toEqual({ at: expect.any(String) });

    expect(await remind(buyerId, inviteId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await remind(await seller(tx, "Other Seller"), inviteId)).toMatchObject({ code: "NOT_FOUND" });
    // Asked for twice, as a browser does when the answer got lost, it is still one.
    for (let time = 0; time < 2; time += 1) expect(await remind(sellerId, inviteId)).toEqual({ message: "Reminder sent", ok: true });
    expect(await tx.message.findMany({ select: { senderUserId: true, templateKey: true }, where: { conversationId, kind: "GUIDED" } })).toEqual([{ senderUserId: sellerId, templateKey: "SELLER_REMINDER" }]);
    expect((await reminderOf(tx, [inviteId])).get(inviteId)).toEqual({ sentAt: expect.any(String) });
    expect(await tx.emailOutbox.count({ where: { kind: "MESSAGE", userId: buyerId } })).toBe(1);
    // A reminder is no reply: the buyer still has to answer.
    expect(dealState(await findMyDeal(tx, buyerId, { inviteId })).kind).toBe("waiting");
  }));

  it("stays unsent like every message while messaging is switched off", () => undone(async (tx) => {
    const { conversationId, inviteId, sellerId } = await withMinutesLeft(tx, 20 * 60);
    vi.stubEnv("LIBER_MESSAGING_V1_ENABLED", "false");
    expect(await remind(sellerId, inviteId)).toMatchObject({ code: "CONFLICT", message: "Messages are closed right now. Try again a little later." });
    expect(await tx.message.count({ where: { conversationId, kind: "GUIDED" } })).toBe(0);
  }));

  it("has no place once the buyer replied or the time is up", () => undone(async (tx) => {
    const answered = await withMinutesLeft(tx, 20 * 60);
    await acceptDeal(tx, await lockMyDeal(tx, answered.buyerId, answered));
    expect(await remind(answered.sellerId, answered.inviteId)).toMatchObject({ code: "CONFLICT" });
    const late = await withMinutesLeft(tx, -1);
    expect(await remind(late.sellerId, late.inviteId)).toMatchObject({ code: "DEAL_CLOSED" });
  }));
});

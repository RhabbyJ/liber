import { randomUUID } from "node:crypto";
import { prisma } from "@liber/db";
import { refresh } from "next/cache";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayKey } from "../../lib/format";
import { waitingCounts } from "../admin/waiting";
import type { Tx } from "../core/db";
import { acceptDeal, dealNames, lockMyDeal } from "../deals/deals";
import { as, buyer, form, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { retryEmails } from "./actions";
import type { MailKind } from "./catalogue";
import { tellAdmins } from "./daily";
import { failedMail, mailHealth } from "./health";
import { notify, queueMail } from "./notify";
import { sendMail } from "./outbox";
import { setEmailPreference } from "./preferences";
import type { Delivery, OutgoingMail, Sender } from "./sender";
import { isStillTrue } from "./wanted";

// The real numbers, unless a test says what waits.
vi.mock("../admin/waiting", async (original) => {
  const real = await original<typeof import("../admin/waiting")>();
  return { ...real, waitingCounts: vi.fn(real.waitingCounts) };
});
vi.mock("./wanted", async (original) => ({ isStillTrue: vi.fn((await original<typeof import("./wanted")>()).isStillTrue) }));

const RESEND: Sender = { from: "LiberDoor <hello@liber.example>", key: "none", kind: "RESEND", origin: "https://liber.example" };
/** Not one of the addresses that count as made up, and yet nobody's: this ending never leaves a local network. */
const NOWHERE = "people.local";
const soon = () => Date.now() + 60_000;
const HOUR = 3_600_000;

/** A sender that answers as told, the last answer again and again, and remembers what it was given. */
function post(...answers: Delivery[]) {
  const given: { mail: OutgoingMail; once: string }[] = [];
  const send = vi.fn(async (_sender: Sender, mail: OutgoingMail, once: string) => {
    given.push({ mail, once });
    return answers[Math.min(given.length, answers.length) - 1] ?? { id: "x", state: "SENT" } satisfies Delivery;
  });
  return { given, run: () => sendMail(soon(), { pause: 0, send, sender: RESEND }), send };
}

/** Somebody with an address that exists as far as LiberDoor can tell. */
async function reader(tx: Tx, roles: Parameters<typeof person>[1] = ["BUYER"]) {
  const id = await person(tx, roles);
  await tx.user.update({ data: { email: `${id}@${NOWHERE}` }, where: { id } });
  return id;
}

const ago = (ms: number) => new Date(Date.now() - ms);

/** A line in the bell with its mail, about something that stays true, so each test decides what stands in its way. */
async function waitingMail(tx: Tx, userId: string, { about = "invites" as "invites" | "letters", due = ago(1_000) } = {}) {
  const id = randomUUID();
  if (about === "invites") await notify(tx, "INVITE_DECLINED", userId, { buyer: "Maya R.", conversationId: id, home: "1 Test Grove Ave", inviteId: id, seller: "Nora E." });
  else await notify(tx, "LOI_DECLINED", userId, { conversationId: id, counter: false, exchangeId: id, home: "1 Test Grove Ave", negotiationId: id, revision: 1, who: "Nora E." });
  const mail = await tx.emailOutbox.findFirstOrThrow({ where: { subjectId: id, userId } });
  return tx.emailOutbox.update({ data: { data: { ...mail.data as object, due: due.toISOString() }, nextAttemptAt: due }, where: { id: mail.id } });
}
const now = (tx: Tx, id: string) => tx.emailOutbox.findUniqueOrThrow({ where: { id } });
/** One after the other: a transaction has one connection. */
async function statuses(tx: Tx, ...ids: string[]) {
  const found = [];
  for (const id of ids) found.push((await now(tx, id)).status);
  return found;
}
/** What others have in the local database, or put there meanwhile, must not get in the way of what a test counts. */
const alone = (test: (tx: Tx) => Promise<void>) => () => undone(async (tx) => {
  await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
  await tx.emailOutbox.deleteMany();
  await test(tx);
});

afterEach(() => vi.unstubAllEnvs());

describe("sending", () => {
  it("hands over what is due, once, and nothing before its time", alone(async (tx) => {
    const userId = await reader(tx);
    const [mail, later] = [await waitingMail(tx, userId), await waitingMail(tx, userId, { due: new Date(Date.now() + HOUR) })];
    const { given, run } = post({ id: "resend-1", state: "SENT" });
    expect(await run()).toMatchObject({ sent: 1 });
    expect(await run()).toMatchObject({ sent: 0 });
    expect(given).toHaveLength(1);
    expect(given[0].mail).toMatchObject({ subject: "A buyer declined your invite", to: `${userId}@${NOWHERE}` });
    expect(await now(tx, mail.id)).toMatchObject({ attempts: 1, leaseUntil: null, providerMessageId: "resend-1", sentAt: expect.any(Date), status: "SENT", workerId: null });
    expect(await now(tx, later.id)).toMatchObject({ attempts: 0, status: "PENDING" });
  }));

  it("starts with what has waited longest", alone(async (tx) => {
    const [a, b] = [await reader(tx), await reader(tx)];
    await waitingMail(tx, a, { due: ago(60_000) });
    await waitingMail(tx, b, { due: ago(120_000) });
    const { given, run } = post({ id: null, state: "SENT" });
    await run();
    expect(given.map(({ mail }) => mail.to.split("@")[0])).toEqual([b, a]);
  }));

  it("lets what is urgent go before that, and what has time after everything else", alone(async (tx) => {
    const [admin, seller, again] = [await reader(tx, ["ADMIN"]), await reader(tx), await reader(tx)];
    await somebodyWaits(tx);
    await daily(tx, admin, new Date(), ago(3 * HOUR));
    await waitingMail(tx, seller, { due: ago(HOUR) });
    await queueMail(tx, { at: ago(1_000), eventKey: "SIGNUP_AGAIN", href: "/login", kind: "SIGNUP_AGAIN", subjectId: again, userId: again });
    const { given, run } = post({ id: null, state: "SENT" });
    await run();
    expect(given.map(({ mail }) => mail.subject)).toEqual(["You already have a LiberDoor account", "A buyer declined your invite", "Decisions are waiting on LiberDoor"]);
  }));

  it("keeps the words it was queued with", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    await tx.$executeRaw`UPDATE public."EmailOutbox" SET data = data || '{"subject": "As it was said then", "text": "And this."}' WHERE id = ${id}`;
    const { given, run } = post({ id: null, state: "SENT" });
    await run();
    expect(given[0].mail.text.startsWith("As it was said then\n\nAnd this.\n\n")).toBe(true);
  }));

  it("leaves a pause between two, because Resend only takes a few a second", alone(async (tx) => {
    for (let count = 0; count < 3; count += 1) await waitingMail(tx, await reader(tx));
    const times: number[] = [];
    await sendMail(soon(), { pause: 150, send: async () => { times.push(Date.now()); return { id: null, state: "SENT" }; }, sender: RESEND });
    expect(times).toHaveLength(3);
    expect(Math.min(times[1] - times[0], times[2] - times[1])).toBeGreaterThanOrEqual(140);
  }));

  it("begins nothing it might not finish in its time", alone(async (tx) => {
    await waitingMail(tx, await reader(tx));
    const { send } = post();
    await sendMail(Date.now() + 10_000, { pause: 0, send, sender: RESEND });
    expect(send).not.toHaveBeenCalled();
  }));
});

describe("what one person would be told at the same time", () => {
  it("is one mail for everything under the same switch, and nobody else's", alone(async (tx) => {
    const [me, other] = [await reader(tx), await reader(tx)];
    const mine = [await waitingMail(tx, me, { due: ago(20 * HOUR) }), await waitingMail(tx, me, { due: ago(3_000) }), await waitingMail(tx, me, { due: ago(-2 * 60_000) })];
    const later = await waitingMail(tx, me, { due: ago(-HOUR) });
    const letter = await waitingMail(tx, me, { about: "letters" });
    const theirs = await waitingMail(tx, other);
    const { given, run } = post({ id: "1", state: "SENT" }, { id: "2", state: "SENT" }, { id: "3", state: "SENT" });
    expect(await run()).toMatchObject({ sent: 3 });
    expect(given.map(({ mail }) => [mail.to.split("@")[0], mail.subject])).toEqual(expect.arrayContaining([
      [me, "A buyer declined your invite (+2 more)"], [me, "Your letter of intent was declined"], [other, "A buyer declined your invite"],
    ]));
    expect(await statuses(tx, ...mine.map(({ id }) => id), later.id, letter.id, theirs.id)).toEqual(["SENT", "SENT", "SENT", "PENDING", "SENT", "SENT"]);
    expect(await mailHealth(RESEND)).toMatchObject({ sentToday: 3 });
  }));

  it("only holds what is still wanted", alone(async (tx) => {
    const me = await reader(tx);
    const [read, open] = [await waitingMail(tx, me, { due: ago(5_000) }), await waitingMail(tx, me)];
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { eventKey: `INVITE_DECLINED:${read.subjectId}`, userId: me } });
    const { given, run } = post({ id: null, state: "SENT" });
    expect(await run()).toMatchObject({ "not needed": 1, sent: 1 });
    expect(given[0].mail.subject).toBe("A buyer declined your invite");
    expect(await statuses(tx, read.id, open.id)).toEqual(["CANCELLED", "SENT"]);
  }));

  it("is tried again as the same mail, and what came meanwhile is another one", alone(async (tx) => {
    const me = await reader(tx);
    const first = [await waitingMail(tx, me, { due: ago(9_000) }), await waitingMail(tx, me)].map(({ id }) => id);
    const { given, run } = post({ reason: "Resend did not answer.", state: "FAILED" }, { id: null, state: "SENT" });
    expect(await run()).toMatchObject({ delayed: 1 });
    const late = await waitingMail(tx, me, { due: ago(60_000) });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(30_000) }, where: { id: { in: first } } });
    expect(await run()).toMatchObject({ sent: 2 });
    const [before, ...after] = given;
    expect(after.filter(({ once }) => once === before.once).map(({ mail }) => mail)).toEqual([before.mail]);
    expect(await statuses(tx, ...first, late.id)).toEqual(["SENT", "SENT", "SENT"]);
  }));

  it("is sent again as a whole when the sender disappeared halfway", alone(async (tx) => {
    const me = await reader(tx);
    const both = [await waitingMail(tx, me, { due: ago(9_000) }), await waitingMail(tx, me)].map(({ id }) => id);
    const given: string[] = [];
    await sendMail(soon(), {
      pause: 0,
      send: async (_, __, once) => {
        given.push(once);
        // Somebody else counts as the worker now, so the answer changes nothing any more: as if this one had stopped here.
        await tx.emailOutbox.updateMany({ data: { leaseUntil: ago(1_000), workerId: "gone" }, where: { id: { in: both } } });
        return { reason: "It stopped.", state: "BUSY" };
      },
      sender: RESEND,
    });
    await waitingMail(tx, me, { due: ago(60_000) });
    const again = post({ id: null, state: "SENT" });
    expect(await again.run()).toMatchObject({ sent: 2 });
    expect(again.given.map(({ once }) => once)).toContain(given[0]);
    expect(await statuses(tx, ...both)).toEqual(["SENT", "SENT"]);
  }));

  it("never holds what is about the account itself", alone(async (tx) => {
    const me = await reader(tx);
    await notify(tx, "BADGE_ENDED", me, { badge: "Pre-approval", badgeId: randomUUID(), href: "/buyer/badges#pre-approval", reason: "It ended." });
    await queueMail(tx, { eventKey: "SIGNUP_AGAIN", href: "/login", kind: "SIGNUP_AGAIN", subjectId: me, userId: me });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(1_000) } });
    const { given, run } = post({ id: null, state: "SENT" });
    await run();
    expect(given.map(({ mail }) => mail.subject)).toEqual(["You already have a LiberDoor account", "One of your badges has ended"]);
  }));
});

describe("mail nobody needs any more is not sent, and says why", () => {
  const skipped = async (tx: Tx, id: string, why: string) => {
    const { run, send } = post();
    expect(await run()).toMatchObject({ "not needed": 1, sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(await now(tx, id)).toMatchObject({ lastError: why, status: "CANCELLED" });
  };

  it("when they turned it off", alone(async (tx) => {
    const userId = await reader(tx);
    const { id } = await waitingMail(tx, userId);
    await setEmailPreference(userId, "invites", false);
    await skipped(tx, id, "They turned these emails off.");
  }));

  it("when the account is suspended", alone(async (tx) => {
    const userId = await reader(tx);
    const { id } = await waitingMail(tx, userId);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: userId } });
    await skipped(tx, id, "The account is suspended.");
  }));

  it("when the account is suspended, also about the account itself: they can open nothing", alone(async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { lastRefreshedAt: ago(40 * 24 * HOUR) });
    await tx.user.update({ data: { email: `${userId}@${NOWHERE}` }, where: { id: userId } });
    await notify(tx, "PROFILE_AWAY", userId, { profileId, seen: "Nov 14, 2026", until: "Jan 23, 2027" });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(1_000) }, where: { userId } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: userId } });
    await skipped(tx, (await tx.emailOutbox.findFirstOrThrow({ where: { userId } })).id, "The account is suspended.");
  }));

  it("when they saw it on LiberDoor first", alone(async (tx) => {
    const userId = await reader(tx);
    await notify(tx, "BADGE_ENDED", userId, { badge: "Pre-approval", badgeId: randomUUID(), href: "/buyer/badges#pre-approval", reason: "It ended." });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: new Date(Date.now() - 1_000) }, where: { userId } });
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId } });
    await skipped(tx, (await tx.emailOutbox.findFirstOrThrow({ where: { userId } })).id, "They saw it on LiberDoor first.");
  }));

  it("when something newer took its place in the bell", alone(async (tx) => {
    const userId = await reader(tx);
    const paper = { documentId: "1", href: "/buyer/badges#funds", label: "proof of funds", reason: "The first page is missing." };
    await notify(tx, "DOCUMENT_REJECTED", userId, { ...paper, decision: "1" });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(1_000) }, where: { userId } });
    const { id } = await tx.emailOutbox.findFirstOrThrow({ where: { userId } });
    await notify(tx, "DOCUMENT_REJECTED", userId, { ...paper, decision: "2" });
    const { given, run } = post({ id: "1", state: "SENT" });
    expect(await run()).toMatchObject({ "not needed": 1, sent: 1 });
    expect(await now(tx, id)).toMatchObject({ lastError: "Something newer took its place.", status: "CANCELLED" });
    expect(given.map(({ mail }) => mail.subject)).toEqual(["One of your documents wasn't approved"]);
  }));

  it("when it is no longer true", alone(async (tx) => {
    const deal = await waitingDeal(tx);
    await tx.user.update({ data: { email: `${deal.buyerId}@${NOWHERE}` }, where: { id: deal.buyerId } });
    const names = { buyer: "Maya R.", conversationId: deal.conversationId, home: "1 Test Grove Ave", inviteId: deal.inviteId, seller: "Nora E." };
    await notify(tx, "INVITE_RECEIVED", deal.buyerId, { ...names, replyBy: "Sat, Dec 26, 11:00 AM PT" });
    await tx.emailOutbox.deleteMany({ where: { userId: { not: deal.buyerId } } });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(1_000) } });
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    await tx.emailOutbox.deleteMany({ where: { kind: { not: "INVITE_RECEIVED" } } });
    await skipped(tx, (await tx.emailOutbox.findFirstOrThrow()).id, "It was no longer true.");
  }));

  it("when it is a test account, whose address cannot exist", alone(async (tx) => {
    const { id } = await waitingMail(tx, await person(tx, ["BUYER"]));
    await skipped(tx, id, "It is a test account.");
  }));

  it("when LiberDoor has forgotten the kind", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    await tx.emailOutbox.update({ data: { kind: "INVITE_SENT_OLD" }, where: { id } });
    await skipped(tx, id, "LiberDoor does not send this anymore.");
  }));

  it("when it is from the time before mails were queued with their words", alone(async (tx) => {
    const { id, subjectId } = await waitingMail(tx, await reader(tx));
    await tx.emailOutbox.update({ data: { data: { due: ago(1_000).toISOString(), eventKey: `INVITE_DECLINED:${subjectId}`, href: "/" } }, where: { id } });
    await skipped(tx, id, "LiberDoor does not send this anymore.");
  }));

  it("but what is about the account itself always goes out", alone(async (tx) => {
    const userId = await reader(tx);
    await setEmailPreference(userId, "account", false);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: userId } });
    for (const kind of ["ACCOUNT_SUSPENDED", "SIGNUP_AGAIN"] satisfies MailKind[]) await queueMail(tx, { at: new Date(Date.now() - 1_000), eventKey: kind, href: "/login", kind, subjectId: userId, userId });
    const { given, run } = post({ id: null, state: "SENT" });
    expect(await run()).toMatchObject({ sent: 2 });
    for (const { mail } of given) expect(mail.headers).toEqual({});
  }));
});

describe("when it does not go through", () => {
  it("is tried again with growing gaps for two days, under the same key and word for word the same", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    const { given, run } = post({ reason: "Resend did not answer.", state: "FAILED" });
    const gaps: number[] = [];
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      await run();
      const mail = await now(tx, id);
      expect(mail).toMatchObject({ attempts: attempt, lastError: "Resend did not answer.", status: "PENDING" });
      gaps.push(Math.round((mail.nextAttemptAt!.getTime() - Date.now()) / 60_000));
      await tx.emailOutbox.update({ data: { nextAttemptAt: new Date(Date.now() - 1_000) }, where: { id } });
    }
    expect(gaps).toEqual([1, 5, 15, 60, 180, 360, 360, 360]);
    expect(new Set(given.map(({ once }) => once)).size).toBe(1);
    expect(new Set(given.map(({ mail }) => JSON.stringify(mail))).size).toBe(1);

    await tx.$executeRaw`UPDATE public."EmailOutbox" SET data = data || jsonb_build_object('due', now() - interval '49 hours') WHERE id = ${id}`;
    expect(await run()).toMatchObject({ failed: 1 });
    expect(await now(tx, id)).toMatchObject({ lastError: "Given up after two days. Resend did not answer.", status: "FAILED" });
    expect(given).toHaveLength(8);
  }));

  it("holds up nobody else when it cannot be checked or leads elsewhere, and is given up after two days", alone(async (tx) => {
    const [me, other] = [await reader(tx), await reader(tx)];
    const [odd, fine, elsewhere] = [await waitingMail(tx, me, { about: "letters", due: ago(9_000) }), await waitingMail(tx, other), await waitingMail(tx, me)];
    const cannotTell = async () => { throw new Error("That is no id."); };
    vi.mocked(isStillTrue).mockImplementationOnce(cannotTell);
    await tx.$executeRaw`UPDATE public."EmailOutbox" SET data = data || '{"href": "https://evil.example/"}' WHERE id = ${elsewhere.id}`;
    const { given, run } = post({ id: null, state: "SENT" });
    // The run counts as failed, so that somebody hears of it, but only once it has done everything else.
    await expect(run()).rejects.toThrow("That is no id.");
    expect(given).toHaveLength(1);
    expect(await statuses(tx, odd.id, fine.id, elsewhere.id)).toEqual(["PENDING", "SENT", "PENDING"]);
    expect(await now(tx, odd.id)).toMatchObject({ attempts: 1, lastError: "That is no id.", leaseUntil: null });
    expect(await now(tx, elsewhere.id)).toMatchObject({ attempts: 1, lastError: "A mail may only lead to LiberDoor." });

    await tx.$executeRaw`UPDATE public."EmailOutbox" SET "nextAttemptAt" = timezone('utc', now()), data = data || jsonb_build_object('due', now() - interval '49 hours') WHERE id = ${odd.id}`;
    vi.mocked(isStillTrue).mockImplementationOnce(cannotTell);
    await expect(run()).rejects.toThrow("That is no id.");
    expect(await now(tx, odd.id)).toMatchObject({ lastError: "Given up after two days. That is no id.", status: "FAILED" });
  }));

  it("gives up a refused address at once, and goes on with the others", alone(async (tx) => {
    const [bad, good] = [await waitingMail(tx, await reader(tx), { due: new Date(Date.now() - 5_000) }), await waitingMail(tx, await reader(tx))];
    const { run } = post({ reason: "Resend: Invalid `to` field.", state: "REFUSED" }, { id: null, state: "SENT" });
    expect(await run()).toMatchObject({ failed: 1, sent: 1 });
    expect(await now(tx, bad.id)).toMatchObject({ lastError: "Resend: Invalid `to` field.", status: "FAILED" });
    expect(await now(tx, good.id)).toMatchObject({ status: "SENT" });
  }));

  it("stops after three in a row, because then it is not the mails", alone(async (tx) => {
    for (let count = 0; count < 5; count += 1) await waitingMail(tx, await reader(tx));
    const { run, send } = post({ reason: "Resend did not answer.", state: "FAILED" });
    expect((await refusal(tx, run)).message).toBe("Resend did not answer.");
    expect(send).toHaveBeenCalledTimes(3);
  }));

  it("costs no attempt when the key or the plan is at fault, and says so", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    const { run, send } = post({ reason: "Resend: API key is invalid", state: "BLOCKED" });
    await expect(run()).rejects.toThrow("API key is invalid");
    expect(await now(tx, id)).toMatchObject({ attempts: 0, status: "PENDING" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await post({ id: null, state: "SENT" }).run()).toMatchObject({ sent: 1 });
  }));

  it("lets go until the next minute when it is too fast", alone(async (tx) => {
    for (let count = 0; count < 3; count += 1) await waitingMail(tx, await reader(tx));
    const { run, send } = post({ reason: "Resend: Too many requests", state: "BUSY" });
    expect(await run()).toMatchObject({ delayed: 1 });
    expect(send).toHaveBeenCalledTimes(1);
  }));

  it("is not lost when the sender disappears halfway: the lease ends and somebody else sends it", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    const lost = { attempts: 1, leaseUntil: new Date(Date.now() + 60_000), lockedAt: new Date(), status: "SENDING", workerId: "gone" } as const;
    await tx.emailOutbox.update({ data: lost, where: { id } });
    expect(await post({ id: null, state: "SENT" }).run()).toMatchObject({ sent: 0 });
    await tx.emailOutbox.update({ data: { leaseUntil: new Date(Date.now() - 1_000) }, where: { id } });
    expect(await post({ id: null, state: "SENT" }).run()).toMatchObject({ sent: 1 });
  }));

  it("does not touch a mail that another worker has taken over in the meantime", alone(async (tx) => {
    const { id } = await waitingMail(tx, await reader(tx));
    await sendMail(soon(), {
      pause: 0,
      send: async () => {
        await tx.emailOutbox.update({ data: { attempts: 2, workerId: "another" }, where: { id } });
        return { reason: "Too late.", state: "REFUSED" };
      },
      sender: RESEND,
    });
    expect(await now(tx, id)).toMatchObject({ lastError: null, status: "SENDING", workerId: "another" });
  }));
});

describe("without a sender", () => {
  const MISSING: Sender = { kind: "MISSING", missing: ["RESEND_FROM_EMAIL"] };
  const run = () => sendMail(soon(), { pause: 0, sender: MISSING });

  it("waits without using up attempts, and what is two days old is over: nobody has to send weeks of news again", alone(async (tx) => {
    const me = await reader(tx);
    const [fresh, old] = [await waitingMail(tx, me), await waitingMail(tx, me, { due: ago(49 * HOUR) })];
    expect(await run()).toMatchObject({ failed: 0, "not needed": 1, sent: 0 });
    expect(await now(tx, fresh.id)).toMatchObject({ attempts: 0, lastError: null, status: "PENDING" });
    expect(await now(tx, old.id)).toMatchObject({ lastError: "Nothing could be sent for two days.", status: "CANCELLED" });
  }));

  it("everybody gets one mail for each switch once there is one, and not one for each thing", alone(async (tx) => {
    const people = [await reader(tx), await reader(tx), await reader(tx)];
    for (const userId of people) for (let hours = 1; hours <= 14; hours += 1) await waitingMail(tx, userId, { about: hours % 2 ? "invites" : "letters", due: ago(3 * hours * HOUR) });
    expect(await run()).toMatchObject({ "not needed": 0, sent: 0 });
    const { given, run: start } = post({ id: null, state: "SENT" });
    expect(await start()).toMatchObject({ sent: 6 });
    expect(new Set(given.map(({ mail }) => `${mail.to} ${mail.subject}`)).size).toBe(6);
    expect(await tx.emailOutbox.count({ where: { status: "SENT" } })).toBe(42);
  }));

  it("the admins are told, with what is missing", alone(async (tx) => {
    await waitingMail(tx, await reader(tx));
    expect(await mailHealth(MISSING)).toMatchObject({
      missing: ["RESEND_FROM_EMAIL"], troubles: [{ text: expect.stringMatching(/^No email is sent\./), todo: expect.stringMatching(/^RESEND_FROM_EMAIL is not set\. To set it, .*vercel\.com/) }], waiting: 1,
    });
    const both = await mailHealth({ kind: "MISSING", missing: ["RESEND_API_KEY", "RESEND_FROM_EMAIL"] });
    expect(both.troubles).toEqual([{ text: expect.stringMatching(/^No email is sent\./), todo: expect.stringMatching(/^RESEND_API_KEY and RESEND_FROM_EMAIL are not set\. To set them, /) }]);
  }));
});

it("a price that goes up and down is one mail for each a day, and always the newest line in the bell", alone(async (tx) => {
  const { buyerId, inviteId } = await waitingDeal(tx);
  await tx.user.update({ data: { email: `${buyerId}@${NOWHERE}` }, where: { id: buyerId } });
  const names = (await dealNames(tx, [inviteId])).get(inviteId)!;
  const { given, run } = post();
  for (const [line, before, price] of [[2, 1_100_000, 1_090_000], [3, 1_090_000, 1_080_000], [4, 1_080_000, 1_085_000]] as const) {
    await notify(tx, "PRICE_CHANGED", buyerId, { ...names, before, line, price, talking: false });
    await tx.emailOutbox.updateMany({ data: { nextAttemptAt: ago(1_000) }, where: { status: "PENDING", userId: buyerId } });
    await run();
  }
  expect(given.map(({ mail }) => mail.text.match(/It went \w+/)?.[0])).toEqual(["It went down", "It went up"]);
  const mails = await tx.emailOutbox.findMany({ orderBy: { createdAt: "asc" }, select: { lastError: true, status: true, subjectId: true }, where: { kind: "PRICE_CHANGED", userId: buyerId } });
  expect(mails.sort((one, other) => one.subjectId!.localeCompare(other.subjectId!))).toMatchObject([{ status: "SENT" }, { lastError: "They had the same mail today.", status: "CANCELLED" }, { status: "SENT" }]);
  expect(await tx.notification.findMany({ where: { type: "PRICE_CHANGED", userId: buyerId } })).toMatchObject([{ body: "$1,085,000, up from $1,080,000" }]);
}));

describe("what the admins see", () => {
  it("counts the queue and names what is late or lost", alone(async (tx) => {
    const userId = await reader(tx);
    expect(await mailHealth(RESEND)).toMatchObject({ failed: 0, from: RESEND.from, late: 0, sentToday: 0, troubles: [], waiting: 0 });
    const [late, lost, sent, old] = [await waitingMail(tx, userId, { due: new Date(Date.now() - 20 * 60_000) }), await waitingMail(tx, userId), await waitingMail(tx, userId), await waitingMail(tx, userId)];
    // Lost for five days: still in the list, but nothing to raise an alarm about.
    await tx.$executeRaw`UPDATE public."EmailOutbox" SET status = 'FAILED', "lastError" = 'Resend was down.', "updatedAt" = timezone('utc', now()) - interval '5 days' WHERE id = ${old.id}`;
    await tx.emailOutbox.update({ data: { lastError: "Resend did not answer." }, where: { id: late.id } });
    await tx.emailOutbox.update({ data: { lastError: "Resend: Invalid `to` field.", status: "FAILED" }, where: { id: lost.id } });
    await tx.emailOutbox.update({ data: { sentAt: new Date(), status: "SENT" }, where: { id: sent.id } });
    expect(await mailHealth(RESEND)).toMatchObject({
      failed: 2, late: 1, sentToday: 1, troubles: [{ text: "1 email is late. Resend did not answer." }, { text: "1 email could not be sent in the last 4 days." }], waiting: 1,
    });
    expect(await failedMail()).toMatchObject([{ id: lost.id, person: { id: userId, name: "Test Person" }, reason: "Resend: Invalid `to` field.", subject: "A buyer declined your invite" }, { id: old.id }]);
    expect([await failedMail(1, userId), await failedMail(1, await reader(tx))].map((list) => list.map(({ id }) => id))).toEqual([[lost.id], []]);
    await tx.user.update({ data: { name: "" }, where: { id: userId } });
    expect((await failedMail())[0].person).toEqual({ id: userId, name: `${userId}@${NOWHERE}` });
  }));

  it("says whether anybody reads the answers", alone(async () => {
    for (const [address, answered] of [["", false], ["help@liber.test", true]] as const) {
      vi.stubEnv("LIBER_SUPPORT_EMAIL", address);
      expect(await mailHealth(RESEND)).toMatchObject({ answered, troubles: [] });
    }
  }));

  it("lets an admin, and nobody else, send a lost one again", alone(async (tx) => {
    const [admin, userId] = [await person(tx, ["ADMIN"]), await reader(tx)];
    const [one, two] = [await waitingMail(tx, userId, { due: ago(60 * HOUR) }), await waitingMail(tx, userId)];
    await tx.emailOutbox.updateMany({ data: { attempts: 9, lastError: "x", status: "FAILED" } });
    expect(await as(await seller(tx), () => retryEmails(null, form({ id: one.id })))).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await now(tx, one.id)).toMatchObject({ status: "FAILED" });

    expect(await as(admin, () => retryEmails(null, form({ id: one.id })))).toMatchObject({ ok: true });
    expect(await now(tx, one.id)).toMatchObject({ attempts: 0, lastError: null, status: "PENDING" });
    expect(await now(tx, two.id)).toMatchObject({ status: "FAILED" });
    expect(await tx.adminAuditLog.findFirst({ where: { action: "email.retried", actorUserId: admin } })).toMatchObject({ targetId: one.id });
    // Its two days begin again, and with them its key: Resend would repeat its old refusal for the old one.
    expect(Date.parse(((await now(tx, one.id)).data as { due: string }).due)).toBeGreaterThan(Date.now() - 60_000);
    expect(await post({ id: null, state: "SENT" }).run()).toMatchObject({ sent: 1 });

    // Another admin, whose page still shows it, reads what happened and gets the page as it is now.
    vi.mocked(refresh).mockClear();
    expect(await as(admin, () => retryEmails(null, form({ id: one.id })))).toMatchObject({ code: "CONFLICT", message: "This was tried again already.", ok: false });
    expect(refresh).toHaveBeenCalledOnce();
    expect(await as(admin, () => retryEmails(null, form({})))).toMatchObject({ message: "1 email is on its way again.", ok: true });
    expect(await now(tx, two.id)).toMatchObject({ status: "PENDING" });
  }));
});

async function somebodyWaits(tx: Tx) {
  const userId = await person(tx, ["SELLER"]);
  await tx.sellerAccess.upsert({ create: { reviewedAt: new Date(), status: "PENDING", userId }, update: { reviewedAt: new Date(), status: "PENDING" }, where: { userId } });
}
const daily = (tx: Tx, userId: string, on: Date, at = ago(1_000)) =>
  queueMail(tx, { at, data: { list: "1 seller" }, eventKey: `ADMIN_DAILY:${dayKey(on)}`, href: "/admin", kind: "ADMIN_DAILY", subjectId: dayKey(on), userId });

describe("the admins' morning mail", () => {
  const [seven, eight, noon] = ["2026-12-24T15:59:00Z", "2026-12-24T16:00:00Z", "2026-12-24T20:00:00Z"].map((at) => new Date(at));

  it("comes once a day, in the morning in Los Angeles, and only when something waits", alone(async (tx) => {
    const admin = await person(tx, ["ADMIN"]);
    await tx.user.update({ data: { email: `${admin}@${NOWHERE}` }, where: { id: admin } });
    const mine = () => tx.emailOutbox.count({ where: { kind: "ADMIN_DAILY", userId: admin } });
    const nothing = { all: 0, documents: 0, homes: 0, profiles: 0, reports: 0, sellers: 0 };
    vi.mocked(waitingCounts).mockResolvedValue(nothing);
    expect(await tellAdmins(eight, false)).toBe(0);
    // Every admin the local database has collected would cost a moment.
    const { waitingCounts: count } = await vi.importActual<typeof import("../admin/waiting")>("../admin/waiting");
    vi.mocked(waitingCounts).mockImplementation(async (id) => (id === admin ? count(id) : nothing));
    await somebodyWaits(tx);
    for (const at of [seven, noon]) expect(await tellAdmins(at, false)).toBe(0);
    expect(await tellAdmins(eight, true)).toBe(0); // testing mode: everybody is an admin
    expect(await tellAdmins(eight, false)).toBe(1);
    expect(await tellAdmins(new Date(eight.getTime() + HOUR), false)).toBe(0);
    expect(await mine()).toBe(1);
    // Everybody hears of what they can decide themselves: here one admin has something, and the others have nothing.
    vi.mocked(waitingCounts).mockImplementation(async (id) => (id === admin ? { ...nothing, all: 3, documents: 2, reports: 1 } : nothing));
    expect(await tellAdmins(new Date(eight.getTime() + 24 * HOUR), false)).toBe(1);
    vi.mocked(waitingCounts).mockReset();
    expect(await mine()).toBe(2);

    const mails = await tx.emailOutbox.findMany({ orderBy: { subjectId: "asc" }, where: { kind: "ADMIN_DAILY", userId: admin } });
    expect(mails.map(({ data }) => (data as { text: string }).text)).toEqual([expect.stringMatching(/^(.*\b)?\d+ sellers?\b.*\.$/), "1 report and 2 documents."]);
  }));

  it("is only sent on its own day: after that there is a newer one", alone(async (tx) => {
    const admin = await reader(tx, ["ADMIN"]);
    await somebodyWaits(tx);
    for (const day of [ago(24 * HOUR), new Date()]) await daily(tx, admin, day);
    expect(await post({ id: null, state: "SENT" }).run()).toMatchObject({ "not needed": 1, sent: 1 });
    expect(await tx.emailOutbox.findFirstOrThrow({ where: { status: "SENT" } })).toMatchObject({ subjectId: dayKey(new Date()) });
  }));
});

it("sends each mail once, also when two workers start in the same moment", async () => {
  // Real people, because two workers need two connections. Other mail that happens to wait is only pretended, like the site's own clock does.
  const people = await Promise.all(Array.from({ length: 5 }, () => person(prisma, ["BUYER"])));
  try {
    const ids = (await Promise.all(people.map(async (userId) => [await waitingMail(prisma, userId), await waitingMail(prisma, userId)]))).flat().map(({ id }) => id);
    const sent: string[] = [];
    const send = async (_: Sender, mail: OutgoingMail, once: string): Promise<Delivery> => {
      await new Promise((done) => setTimeout(done, 20));
      if (people.some((id) => mail.to.startsWith(id))) sent.push(once);
      return { id: null, state: "SENT" };
    };
    const here: Sender = { kind: "PRETEND", origin: "http://localhost:3004" };
    await Promise.all([1, 2].map(() => sendMail(soon(), { pause: 0, send, sender: here })));
    // The site's own clock may have taken some of them in the same second. None may go out twice.
    expect(new Set(sent).size).toBe(sent.length);
    expect(await prisma.emailOutbox.count({ where: { attempts: 1, id: { in: ids }, status: "SENT" } })).toBe(ids.length);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: people } } });
    await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ANY (${people}::uuid[])`;
  }
});

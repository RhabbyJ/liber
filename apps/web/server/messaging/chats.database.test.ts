import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { block } from "../blocks/actions";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { declineInvite, stillInterested } from "../invites/actions";
import { sentLetter, submit } from "../loi/letters.test-helper";
import { as, buyer, form, home, invite, person, undone, waitingDeal } from "../test/database";
import { endConversation, reportMessage } from "./actions";
import { browserOf, inDays, openDeal } from "./routes.test-helper";
import { unreadConversationCount } from "./unread";

/** What happens, once each, right before and right after the state of one chat is read. */
const aroundChat = vi.hoisted(() => {
  const nothing = async () => {};
  const happens = { after: nothing, before: nothing };
  return Object.assign(happens, { let: async (when: "after" | "before") => { const now = happens[when]; happens[when] = nothing; await now(); } });
});
vi.mock("./chats", async (original) => {
  const chats = await original<typeof import("./chats")>();
  return { ...chats, myChat: async (...asked: Parameters<typeof chats.myChat>) => {
    await aroundChat.let("before");
    const mine = await chats.myChat(...asked);
    await aroundChat.let("after");
    return mine;
  } };
});

/** Moves the newest line into the past, because everything in a test happens at the same moment. */
const age = (tx: Tx, conversationId: string, hours: number) =>
  tx.$executeRaw`UPDATE public."Conversation" SET "lastMessageAt" = timezone('utc', now()) - make_interval(hours => ${hours}::integer) WHERE id = ${conversationId}::uuid`;

/** One seller with an invite to each of these buyers, the first one the newest. */
async function sellerWith(tx: Tx, names: string[]) {
  const first = await waitingDeal(tx);
  const deals = [];
  for (const [index, name] of names.entries()) {
    const { profileId, userId } = await buyer(tx, name);
    const propertyId = await home(tx, first.sellerId, { addressLine1: `${index + 1} Olive Street`, city: "Pasadena" });
    deals.push({ ...await invite(tx, { profileId, propertyId, sellerId: first.sellerId }), userId });
    await age(tx, deals[index]!.conversationId, index + 1);
  }
  await age(tx, first.conversationId, 500);
  return { deals, first, selling: browserOf(first.sellerId), sellerId: first.sellerId };
}

describe("the list", () => {
  it("shows both people the other one, and nothing they must not have", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, inviteId, profileId, propertyId, sellerId, selling } = await openDeal(tx);
    await buying.read(conversationId, 1);
    const [mine] = (await buying.list()).json.rows;
    const [theirs] = (await selling.list()).json.rows;
    expect(mine).toMatchObject({ homeHref: `/buyer/invites/${inviteId}`, last: { text: "Hi Nora, I'd love to see it.", you: true }, person: { name: "Nora E." }, profileId: null, unread: 0 });
    // The seller's last words are those of the invite.
    const wrote = await tx.message.findMany({ orderBy: { seq: "asc" }, select: { createdAt: true }, where: { conversationId, senderUserId: { not: null } } });
    expect([theirs!.wroteAt, mine!.wroteAt]).toEqual(wrote.map(({ createdAt }) => createdAt.toISOString()));
    expect(theirs).toMatchObject({ homeHref: `/seller/properties/${propertyId}/edit`, last: { you: false }, person: { name: "Maya R." }, profileId, role: "SELLER", unread: 1 });
    for (const { text } of [await buying.list(), await buying.open(conversationId), await selling.list(), await selling.open(conversationId)]) {
      for (const secret of [buyerId, sellerId, "test.invalid", "Ellison", "Rivera"]) expect(text).not.toContain(secret);
    }
  }));

  it("leaves buyers the home they were sent once the seller took it back, and nothing that changed since", () => undone(async (tx) => {
    const { buying, conversationId, propertyId, sellerId, selling } = await openDeal(tx);
    const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ select: { addressLine1: true }, where: { id: propertyId } });
    await tx.propertyImage.create({ data: { id: "cover-of-test", propertyId, propertyIdentityVersion: 1, storagePath: `${propertyId}/cover`, widths: [320] } });
    expect((await buying.list()).text).toContain("cover-of-test");
    await as(sellerId, () => endConversation(null, form({ conversationId })));
    await tx.sellerProperty.update({ data: { price: 5, squareFeet: 7 }, where: { id: propertyId } });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: propertyId } });
    for (const { json, text } of [await buying.open(conversationId), await buying.list(), await buying.list("q=pasadena")]) {
      expect("chat" in json ? json.chat.home : json.rows[0]!.home).toMatchObject({ address: addressLine1, photos: [], price: 1_100_000, squareFeet: 1_600 });
      expect(text).not.toContain("cover-of-test");
    }
    expect((await selling.open(conversationId)).json.chat.home).toMatchObject({ photos: [{ id: "cover-of-test" }], price: 5 });
  }));

  it("shows buyers who ended it themselves the home as it is, until it is another one", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, propertyId } = await openDeal(tx);
    await as(buyerId, () => endConversation(null, form({ conversationId })));
    await tx.sellerProperty.update({ data: { price: 990_000 }, where: { id: propertyId } });
    expect((await buying.open(conversationId)).json.chat.home.price).toBe(990_000);
    await tx.sellerProperty.update({ data: { addressLine1: "99 Secret Lane" }, where: { id: propertyId } });
    expect((await buying.open(conversationId)).json.chat.home.price).toBe(1_100_000);
    for (const { text } of [await buying.open(conversationId), await buying.list(), await buying.list("q=secret")]) expect(text).not.toContain("Secret");
    expect((await buying.list("q=secret")).json.rows).toEqual([]);
  }));

  it("goes on where the page before ended, whatever has moved in between", () => undone(async (tx) => {
    const { deals, first, selling } = await sellerWith(tx, Array.from({ length: 34 }, () => "Page Tester"));
    const one = (await selling.list()).json;
    expect(one.rows.map(({ id }) => id)).toEqual(deals.slice(0, 30).map(({ conversationId }) => conversationId));
    await age(tx, deals[33]!.conversationId, 0);
    const two = (await selling.list(`after=${one.next}`)).json;
    expect(two).toMatchObject({ next: null });
    expect(two.rows.map(({ id }) => id)).toEqual([...deals.slice(30, 33).map(({ conversationId }) => conversationId), first.conversationId]);
  }), 30_000);

  it("refuses a page that begins at no real place", () => undone(async (tx) => {
    const { buying } = await openDeal(tx);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const after of ["1", `1798131600000_${"-".repeat(36)}`]) expect((await buying.list(`after=${after}`)).status).toBe(400);
    expect(quiet).not.toHaveBeenCalled();
    quiet.mockRestore();
  }));

  it("gives the rows somebody asks for again, as far as they are theirs", () => undone(async (tx) => {
    const { deals, selling } = await sellerWith(tx, ["Ana María Lopez", "Ben Stone"]);
    const [ana, ben] = deals.map(({ conversationId }) => conversationId);
    const { conversationId: ofOthers } = await waitingDeal(tx);
    await selling.change(ben!, { archived: true });
    const { json: { rows } } = await selling.list(`ids=${[ben, ofOthers, ana, randomUUID()].join(",")}`);
    expect(rows.map(({ archived, id }) => [id, archived]).sort()).toEqual([[ana, false], [ben, true]].sort());
    for (const ids of ["nothing", `${ana},`, Array.from({ length: 51 }, () => randomUUID()).join(",")]) expect((await selling.list(`ids=${ids}`)).status).toBe(400);
  }));

  it("brings an archived chat back once either of them writes, and not by reading it", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const tabs = async () => [(await selling.list()).json.rows.length, (await selling.list("tab=archived")).json.rows.length];
    await selling.change(conversationId, { archived: true });
    expect(await tabs()).toEqual([0, 1]);
    expect((await buying.list()).json.rows).toHaveLength(1);
    await selling.change(conversationId, { archived: false });
    expect(await tabs()).toEqual([1, 0]);
    await selling.change(conversationId, { archived: true });
    await selling.read(conversationId, 3);
    expect(await tabs()).toEqual([0, 1]);
    for (const either of [buying, selling]) {
      await either.say(conversationId, "Still there?");
      expect(await tabs()).toEqual([1, 0]);
      await selling.change(conversationId, { archived: true });
      expect(await tabs()).toEqual([0, 1]);
    }
  }));

  it("can be marked as unread, from the other person's newest line on", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const row = async () => (await selling.list()).json.rows[0];
    await buying.say(conversationId, "One more thing");
    await selling.say(conversationId, "Yes?");
    expect(await row()).toMatchObject({ lastSeq: 5, newsSeq: 4, readSeq: 5, unread: 0 });
    // It had come back by the seller's own message, and stays in the list.
    await selling.change(conversationId, { archived: true });
    await selling.say(conversationId, "Go ahead");
    await selling.change(conversationId, { unread: true });
    expect(await row()).toMatchObject({ archived: false, newsSeq: 4, readSeq: 3, unread: 1 });
    await selling.read(conversationId, 6);
    expect(await row()).toMatchObject({ readSeq: 4, unread: 0 });
    // One that was put away stays away. Where the other one has said nothing yet, there is nothing to mark.
    await selling.change(conversationId, { archived: true, unread: true });
    expect((await selling.list("tab=archived")).json.rows[0]).toMatchObject({ archived: true, unread: 1 });
    const waiting = await waitingDeal(tx);
    const seller = browserOf(waiting.sellerId);
    await seller.change(waiting.conversationId, { unread: true });
    expect((await seller.list()).json.rows[0]).toMatchObject({ newsSeq: 0, readSeq: 1, unread: 0 });
  }));

  it("counts what the other person wrote after the last line seen, unless it is muted or put away", () => undone(async (tx) => {
    const { buying, conversationId, sellerId, selling } = await openDeal(tx);
    const inNavigation = async () => (await tx.$queryRaw<{ count: number }[]>`SELECT ${unreadConversationCount(sellerId)} AS count`)[0]!.count;
    const counts = async () => [(await selling.list()).json.rows[0]!.unread, (await selling.list("tab=unread")).json.rows.length, await inNavigation()];
    expect(await counts()).toEqual([1, 1, 1]);
    await selling.read(conversationId, 3);
    expect(await counts()).toEqual([0, 0, 0]);
    await selling.say(conversationId, "Hi Maya");
    // The marker neither goes back nor past the newest line, so the next message is new again.
    await selling.read(conversationId, 1);
    await selling.read(conversationId, 999);
    expect((await selling.open(conversationId)).json.chat).toMatchObject({ lastSeq: 4, readSeq: 4 });
    await buying.say(conversationId, "Hi Nora");
    expect(await counts()).toEqual([1, 1, 1]);
    await selling.change(conversationId, { muted: true });
    expect(await counts()).toEqual([1, 0, 0]);
    expect((await buying.open(conversationId)).json.chat.muted).toBe(false);
    // Archived without having seen the last line: nothing in the list would explain a count.
    await selling.change(conversationId, { archived: true, muted: false });
    expect([(await selling.list("tab=archived")).json.rows[0]!.unread, (await selling.list("tab=unread")).json.rows.length, await inNavigation()]).toEqual([1, 0, 0]);
  }));

  it("does not count what somebody has already answered, or ended without a look", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, selling } = await openDeal(tx);
    await selling.say(conversationId, "Hi Maya");
    expect((await selling.list()).json.rows[0]).toMatchObject({ readSeq: 4, unread: 0 });
    expect((await buying.list()).json.rows[0]!.unread).toBe(1);
    await as(buyerId, () => block(null, form({ conversationId })));
    expect((await buying.list()).json.rows[0]).toMatchObject({ last: { text: "You blocked Nora." }, unread: 0 });
    // Something was only done, and that is one piece of news, however many lines it takes.
    expect((await selling.list()).json.rows[0]).toMatchObject({ unread: 1 });
  }));

  it("leaves an invite without an answer to the count of the invites", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await waitingDeal(tx);
    const row = async (userId: string) => (await browserOf(userId).list()).json.rows[0];
    expect(await row(buyerId)).toMatchObject({ answered: false, newsSeq: 1, readSeq: 0, unread: 0 });
    expect((await browserOf(buyerId).list("tab=unread")).json.rows).toEqual([]);
    await as(buyerId, () => block(null, form({ conversationId })));
    expect(await row(sellerId)).toMatchObject({ unread: 0 });
  }));

  it("says how many letters of intent there are, also once they are finished", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await sentLetter(tx);
    const letters = async (userId: string) => (await browserOf(userId).list()).json.letters;
    expect([await letters(buyerId), await letters(sellerId)]).toEqual([{ open: 1, total: 1 }, { open: 1, total: 1 }]);
    await as(buyerId, () => endConversation(null, form({ conversationId })));
    expect(await letters(sellerId)).toEqual({ open: 0, total: 1 });
    expect(await letters((await waitingDeal(tx)).buyerId)).toEqual({ open: 0, total: 0 });
  }));

  it("a buyer who reads an invite has seen it", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const viewedAt = async () => (await tx.invite.findUniqueOrThrow({ select: { viewedAt: true }, where: { id: inviteId } })).viewedAt;
    await browserOf(sellerId).read(conversationId, 1);
    expect(await viewedAt()).toBeNull();
    await browserOf(buyerId).read(conversationId, 1);
    expect(await viewedAt()).not.toBeNull();
  }));
});

describe("search", () => {
  it("finds people by the name they show, homes and messages, in every tab", () => undone(async (tx) => {
    const { deals, selling } = await sellerWith(tx, ["Ana María Lopez", "Ben Stone"]);
    const [ana, ben] = deals.map(({ conversationId }) => conversationId);
    const found = async (q: string) => (await selling.list(`q=${encodeURIComponent(q)}`)).json.rows.map(({ id }) => id);
    expect(await found("ana")).toEqual([ana]);
    expect(await found("ANA l")).toEqual([ana]);
    expect(await found("2 olive")).toEqual([ben]);
    expect(await found("ben pasadena")).toEqual([ben]);
    // Whoever knows a surname must not be able to check it.
    expect(await found("Stone")).toEqual([]);

    await browserOf(deals[1]!.userId).say(ben!, "We could do 100% cash, and the garage matters most to us.");
    await selling.change(ben!, { archived: true });
    const [row] = (await selling.list("q=garage")).json.rows;
    expect(row).toMatchObject({ found: { seq: 3 }, id: ben });
    expect(row!.found!.text).toContain("garage");
    expect(await found("100%")).toEqual([ben]);
    expect(await found("%")).toEqual([ben]);
    expect(await found("_")).toEqual([]);
  }));

  it("needs a word", () => undone(async (tx) => {
    const { buying } = await openDeal(tx);
    for (const q of [",", "#", " , "]) expect((await buying.list(`q=${encodeURIComponent(q)}`)).json.rows).toEqual([]);
    expect((await buying.list(`q=${encodeURIComponent("nora ,")}`)).json.rows).toHaveLength(1);
  }));

  it("does not find or show what an admin removed", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const { json } = await buying.say(conversationId, "Something terrible");
    await tx.$executeRaw`UPDATE public."Message" SET "moderationStatus" = 'REDACTED' WHERE id = ${json.line.id}::uuid`;
    for (const { text } of [await selling.open(conversationId), await selling.list(), await selling.list("q=terrible"), await buying.open(conversationId)]) expect(text).not.toContain("terrible");
    expect((await selling.open(conversationId)).json.lines.at(-1)).toMatchObject({ removed: true, text: "This message was removed by LiberDoor." });
    expect((await selling.open(conversationId)).json.chat.moderatedAt).not.toBeNull();
  }));

  it("does not show words with the mark that they are hidden, however close the two moments are", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const { json } = await buying.say(conversationId, "Something terrible");
    // Whatever is read at the same time as the chat has been read by then.
    aroundChat.before = async () => {
      await sleep(50);
      await tx.$executeRaw`UPDATE public."Message" SET "moderationStatus" = 'REDACTED' WHERE id = ${json.line.id}::uuid`;
    };
    const opened = await selling.open(conversationId);
    expect(opened.json.chat.moderatedAt).not.toBeNull();
    expect(opened.json.lines.at(-1)).toMatchObject({ removed: true });
    expect(opened.text).not.toContain("terrible");
  }));
});

describe("a long conversation", () => {
  it("comes in parts, without gaps or repetition", () => undone(async (tx) => {
    const { buyerId, conversationId, selling } = await openDeal(tx);
    await tx.$executeRaw`
      INSERT INTO public."Message" (id, "conversationId", "senderUserId", kind, body, "clientMessageId")
      SELECT gen_random_uuid(), ${conversationId}::uuid, ${buyerId}::uuid, 'FREE_TEXT', 'Line ' || n, gen_random_uuid() FROM generate_series(1, 97) n`;
    const newest = (await selling.open(conversationId)).json;
    expect([newest.lines.length, newest.lines[0]!.seq, newest.lines.at(-1)!.seq, newest.more]).toEqual([40, 61, 100, true]);
    const older = (await selling.open(conversationId, "before=61")).json;
    expect([older.lines[0]!.seq, older.lines.at(-1)!.seq, older.more]).toEqual([21, 60, true]);
    const oldest = (await selling.open(conversationId, "before=21")).json;
    expect([oldest.lines[0]!.seq, oldest.lines.at(-1)!.seq, oldest.more]).toEqual([1, 20, false]);
    const news = (await selling.open(conversationId, "after=98")).json;
    expect([news.lines.map(({ seq }) => seq), news.more]).toEqual([[99, 100], false]);
    // A line that was found stands in the middle, with as much before it as after it.
    const around = async (seq: number) => {
      const { lines, more } = (await selling.open(conversationId, `around=${seq}`)).json;
      return [lines[0]!.seq, lines.at(-1)!.seq, lines.length, more];
    };
    expect([await around(50), await around(5), await around(99)]).toEqual([[11, 90, 80, true], [1, 45, 45, false], [60, 100, 41, true]]);
  }));

  it("ends with the last line that its state knows of, however close the two moments are", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, selling } = await openDeal(tx);
    for (const query of ["", "after=2", "around=2", "around=99", "before=99"]) {
      aroundChat.after = async () => { await buying.say(conversationId, "One more"); };
      const { chat, lines } = (await selling.open(conversationId, query)).json;
      expect([query, lines.at(-1)!.seq]).toEqual([query, chat.lastSeq]);
    }
    // Beside the line that ends it, the box to write in would stay.
    aroundChat.after = async () => { await as(buyerId, () => endConversation(null, form({ conversationId }))); };
    const [then, now] = [(await selling.open(conversationId)).json, (await selling.open(conversationId)).json];
    expect([then.chat.state.kind, then.lines.at(-1)!.event]).toEqual(["open", undefined]);
    expect([now.chat.state.kind, now.lines.at(-1)!.event]).toEqual(["ended", "DEAL_ENDED"]);
  }));

  it("leads from each line about a letter to the version it is about, also when only the newest line is read", () => undone(async (tx) => {
    const { conversationId, letterId, sellerId } = await sentLetter(tx);
    await submit(tx, sellerId, letterId, { price: 118_000_000 });
    const { chat, letters, lines } = (await browserOf(sellerId).open(conversationId)).json;
    const [first, second] = lines.filter(({ event }) => event?.startsWith("LOI_")).map(({ ref }) => ref!);
    const links = { [first!]: { href: `/negotiations/${letterId}?version=1`, price: "$1,100,000" }, [second!]: { href: `/negotiations/${letterId}`, price: "$1,180,000" } };
    expect(letters).toMatchObject(links);
    // Whoever only asks for what is new must hear that the first one is no longer the newest.
    expect((await browserOf(sellerId).open(conversationId, `after=${chat.lastSeq - 1}`)).json).toMatchObject({ letters: links, lines: [{ ref: second }] });
  }));
});

describe("ending and reporting", () => {
  it("either side can end it, with its tours, and the other one hears who did", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, sellerId, selling } = await openDeal(tx);
    await selling.propose(conversationId, [inDays(2, "10:00")]);
    const waiting = await waitingDeal(tx);
    const end = (who: string, id: string) => as(who, () => endConversation(null, form({ conversationId: id })));
    expect(await end(waiting.buyerId, waiting.conversationId)).toMatchObject({ code: "CONFLICT", message: "Nobody has replied yet. Decline the invite instead." });
    expect(await end(waiting.buyerId, conversationId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await end(buyerId, conversationId)).toMatchObject({ ok: true });
    expect(await end(sellerId, conversationId)).toMatchObject({ ok: true });
    expect((await selling.open(conversationId)).json).toMatchObject({ chat: { state: { reason: "ENDED_BY_OTHER" }, tours: [] }, tours: [{ decidedBy: "them", status: "CANCELLED" }] });
    expect((await buying.open(conversationId)).json.chat.state).toMatchObject({ reason: "ENDED_BY_YOU" });
  }));

  it("without a reply it cannot be ended, only declined, also on hold", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const chat = async () => (await browserOf(buyerId).open(conversationId)).json.chat;
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect(await chat()).toMatchObject({ answered: false, state: { kind: "hold" } });
    expect(await as(buyerId, () => endConversation(null, form({ conversationId })))).toMatchObject({ code: "CONFLICT" });
    expect(await as(buyerId, () => declineInvite(null, form({ inviteId })))).toMatchObject({ ok: true });
    expect(await chat()).toMatchObject({ answered: false, state: { reason: "DECLINED_BY_YOU" } });
    expect((await (await openDeal(tx)).buying.list()).json.rows[0]).toMatchObject({ answered: true });
  }));

  it("leaves a buyer who said no the way back, and the seller then the one to invite them again", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const next = async () => [(await browserOf(buyerId).open(conversationId)).json.next, (await browserOf(sellerId).open(conversationId)).json.next];
    expect(await next()).toEqual([null, null]);
    await as(buyerId, () => declineInvite(null, form({ inviteId })));
    // One home only, and she has said no to it.
    expect(await next()).toEqual(["ASK", null]);
    await as(buyerId, () => stillInterested(null, form({ inviteId })));
    expect(await next()).toEqual(["FOUND", "AGAIN"]);
    await tx.buyerProfile.updateMany({ data: { status: "PAUSED" }, where: { userId: buyerId } });
    expect(await next()).toEqual(["OFFLINE", null]);
    expect((await browserOf(sellerId).list()).json.rows[0]).toMatchObject({ last: { text: "Maya declined this invite." }, state: { interestedAt: expect.any(String) } });
  }));

  it("says that somebody is blocked, also in a chat that had ended before, and offers no new invite then", () => undone(async (tx) => {
    const { buying, conversationId, sellerId, selling } = await openDeal(tx);
    const seen = async (browser: typeof buying) => { const { chat, next } = (await browser.open(conversationId)).json; return { blocked: chat.blocked, next, reason: "reason" in chat.state ? chat.state.reason : null }; };
    expect(await seen(selling)).toEqual({ blocked: false, next: null, reason: null });
    await as(sellerId, () => endConversation(null, form({ conversationId })));
    expect([await seen(selling), await seen(buying)]).toEqual([{ blocked: false, next: "AGAIN", reason: "ENDED_BY_YOU" }, { blocked: false, next: "FOUND", reason: "ENDED_BY_OTHER" }]);
    await as(sellerId, () => block(null, form({ conversationId })));
    expect([await seen(selling), await seen(buying)]).toEqual([{ blocked: true, next: null, reason: "ENDED_BY_YOU" }, { blocked: false, next: "FOUND", reason: "ENDED_BY_OTHER" }]);
  }));

  it("the words of an invite can be reported before anybody has replied", () => undone(async (tx) => {
    const { buyerId, conversationId } = await waitingDeal(tx);
    const [invite] = (await browserOf(buyerId).open(conversationId)).json.lines;
    expect(invite).toMatchObject({ by: "them", invite: true });
    expect(await as(buyerId, () => reportMessage(null, form({ category: "SPAM", conversationId, details: "", messageId: invite!.id })))).toMatchObject({ ok: true });
    expect(await tx.messageReport.findFirst({ where: { conversationId } })).toMatchObject({ evidenceBodySnapshot: invite!.text });
  }));

  it("a report needs a message of the other person, keeps the evidence, and can block", () => undone(async (tx) => {
    const { buying, conversationId, sellerId, selling } = await openDeal(tx);
    const { json: { line: theirs } } = await buying.say(conversationId, "Pay me outside of this site");
    const { json: { line: own } } = await selling.say(conversationId, "No.");
    const report = (who: string, messageId: string, more = {}) =>
      as(who, () => reportMessage(null, form({ category: "OFF_PLATFORM_PAYMENT_REQUEST", conversationId, details: "Twice now", messageId, ...more })));
    expect(await report(sellerId, own.id)).toMatchObject({ code: "NOT_FOUND" });
    expect(await report(await person(tx, ["SELLER"]), theirs.id)).toMatchObject({ code: "NOT_FOUND" });
    expect(await report(sellerId, theirs.id, { category: "" })).toMatchObject({ code: "INVALID", errors: { category: "Choose what is wrong." } });
    expect(await report(sellerId, theirs.id)).toMatchObject({ ok: true });
    expect(await report(sellerId, theirs.id, { block: "on" })).toMatchObject({ ok: true });
    const kept = await tx.messageReport.findMany({ where: { conversationId } });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ details: "Twice now", evidenceBodySnapshot: "Pay me outside of this site", status: "OPEN" });
    expect((await selling.open(conversationId)).json.chat.state).toMatchObject({ reason: "BLOCKED_BY_YOU" });
  }));
});

describe("what the other side must not learn", () => {
  /** An answer without what differs between any two conversations. */
  const shape = (text: string) => text
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}|c[a-z0-9]{24}/g, "id").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time").replace(/\d+ Test Grove Ave/g, "home").replace(/(code[\\":]+)[0-9A-F]{12}/g, "$1code").replace(/(color[\\":]+)\d/g, "$1color");

  /** Everything this person can see and be told about the conversation. */
  async function seenBy(tx: Tx, userId: string, conversationId: string) {
    const [told, me] = [
      await tx.notification.findMany({ orderBy: [{ createdAt: "asc" }, { type: "asc" }], select: { body: true, title: true, type: true }, where: { userId } }), browserOf(userId),
    ];
    const answers = [
      await me.open(conversationId), await me.list(), await me.say(conversationId, "Hello?"), await me.propose(conversationId, [inDays(2, "10:00")]), await me.tours(conversationId),
    ];
    return shape(JSON.stringify([answers.map(({ status, text }) => [status, text]), told]));
  }

  const ORDINARY = [
    ["after a reply, from the seller", openDeal, "SELLER", "CLOSED_BY_SELLER", "ended this chat"],
    ["after a reply, from the buyer", openDeal, "BUYER", "CLOSED_BY_BUYER", "ended this chat"],
    ["before a reply, from the seller", waitingDeal, "SELLER", "WITHDRAWN", "withdrew this invite"],
    ["before a reply, from the buyer", waitingDeal, "BUYER", "DECLINED", "declined this invite"],
  ] as const;
  it.each(ORDINARY)("a block looks exactly like an ordinary end: %s", (_, make, from, reason, words) => undone(async (tx) => {
    const [blocked, ended] = [await make(tx), await make(tx)];
    const sides = (deal: typeof blocked) => (from === "SELLER" ? [deal.sellerId, deal.buyerId] : [deal.buyerId, deal.sellerId]) as [string, string];
    const [[blocker, unaware], [actor, other]] = [sides(blocked), sides(ended)];
    expect(await as(blocker, () => block(null, form({ conversationId: blocked.conversationId })))).toMatchObject({ ok: true });
    await endDeals(tx, { actorId: actor, inviteIds: [ended.inviteId], reason });
    const ordinary = await seenBy(tx, other, ended.conversationId);
    expect(ordinary).toContain(words);
    expect(await seenBy(tx, unaware, blocked.conversationId)).toBe(ordinary);
  }));

  it("a suspended person looks exactly like a home under review", () => undone(async (tx) => {
    const [suspended, reviewed, account] = [await openDeal(tx), await openDeal(tx), await openDeal(tx)];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: suspended.sellerId } });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: reviewed.propertyId } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Test" }, where: { id: account.sellerId } });
    const paused = await seenBy(tx, reviewed.buyerId, reviewed.conversationId);
    expect(paused).toContain("on hold");
    expect(await seenBy(tx, suspended.buyerId, suspended.conversationId)).toBe(paused);
    expect(await seenBy(tx, account.buyerId, account.conversationId)).toBe(paused);
  }));
});

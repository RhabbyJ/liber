import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { person, undone } from "../test/database";
import type { NoticeData, NoticeType } from "./catalogue";
import { notify } from "./notify";

const home = "1 Test Grove Ave";
const invite = (id: string) => ({ buyer: "Maya R.", conversationId: id, home, inviteId: id, seller: "Nora E." });
const invited = (id: string) => ({ ...invite(id), replyBy: "Sat, Dec 26, 11:00 AM PT" });
const price = (id: string, line: number) => ({ ...invite(id), before: 900_000, line, price: 900_000 - line, talking: true });
const letter = (id: string, revision: number) =>
  ({ answerBy: "Sat, Dec 26, 11:00 AM PT", conversationId: id, counter: false, exchangeId: `letter-${id}`, home, kind: "letter" as const, negotiationId: `letter-${id}`, revision, who: "Nora E." });
const tour = (id: string, tourId: string) => ({ conversationId: id, home, times: 2, tourId, when: "Sat, Dec 26 at 11:00 AM PT", who: "Nora E." });
const held = (id: string, at: number) => ({ answerBy: null, at, conversationId: id, home, who: "Nora E." });
const decided = (propertyId: string, decisionId: string) => ({ decisionId, home, propertyId, reason: "The first page is missing.", version: 1, watched: true });
const alert = (searchId: string, at: string) => ({ at, count: 3, name: "Up to $1.2M", query: "", searchId });
const paper = (row: string) => ({ badge: "Badge", badgeId: row, covers: null, decision: "1", documentId: row, href: `/buyer/badges#${row}`, label: "document", reason: "The first page is missing.", wants: null });

type Told = { [T in NoticeType]: [T, NoticeData<T>] }[NoticeType];
async function tell(tx: Tx, userId: string, ...lines: Told[]) {
  for (const [type, data] of lines) await notify(tx, type, userId, data as never);
}
const bell = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { eventKey: "asc" }, where: { userId } })).map(({ eventKey }) => eventKey);

describe("a line takes the place of", () => {
  it.each<[string, Told[], string[]]>([
    ["the invite it reminds of, and of the reminder before",
      [["INVITE_RECEIVED", invited("a")], ["INVITE_REMINDER", { ...invited("a"), ends: 1, hours: 24 }], ["INVITE_REMINDER", { ...invited("a"), ends: 1, hours: 4 }]],
      ["INVITE_REMINDER:a:4:1"]],
    ["every older version of a letter",
      [["LOI_RECEIVED", letter("a", 1)], ["LOI_EXPIRING", { ...letter("a", 1), hours: 24 }], ["LOI_RECEIVED", letter("a", 2)], ["LOI_RECEIVED", letter("a", 3)]],
      ["LOI_RECEIVED:letter-a:3"]],
    ["the price before", [["PRICE_CHANGED", price("a", 4)], ["PRICE_CHANGED", price("a", 7)]], ["PRICE_CHANGED:a:7"]],
    ["the times that led to a tour, and of a tour that is cancelled",
      [["TOUR_DECLINED", tour("a", "1")], ["TOUR_PROPOSED", tour("a", "2")], ["TOUR_CONFIRMED", tour("a", "2")], ["TOUR_REMINDER", tour("a", "2")], ["TOUR_CANCELLED", tour("a", "2")]],
      ["TOUR_CANCELLED:2"]],
    ["the tour that is on hold, and is on again", [["TOUR_REMINDER", tour("a", "2")], ["TOUR_HELD", { ...tour("a", "2"), at: 5 }], ["TOUR_REMINDER", { ...tour("a", "2"), at: 6 }]], ["TOUR_REMINDER:2:6"]],
    ["the times nobody has answered, and of the reminder of them", [["TOUR_PROPOSED", tour("a", "1")], ["TOUR_WAITING", tour("a", "1")], ["TOUR_MISSED", tour("a", "1")]], ["TOUR_MISSED:1"]],
    ["the hold that is over, and of the one before", [["DEAL_HELD", held("a", 1)], ["DEAL_RESUMED", held("a", 2)], ["DEAL_HELD", held("a", 3)], ["DEAL_RESUMED", held("a", 4)]], ["DEAL_RESUMED:a:4"]],
    ["whatever wants an answer in a chat that has ended",
      [["TOUR_PROPOSED", tour("a", "1")], ["LOI_RECEIVED", letter("a", 1)], ["PRICE_CHANGED", price("a", 4)], ["DEAL_SILENT", { ...held("a", 1), since: 2 }], ["DEAL_HELD", held("a", 5)], ["DEAL_ENDED", { ...invite("a"), who: null }]],
      ["DEAL_ENDED:a"]],
    ["the decision about a home before it", [["HOME_REJECTED", decided("a", "1")], ["HOME_VERIFIED", decided("a", "2")], ["HOME_UNVERIFIED", decided("a", "3")]], ["HOME_UNVERIFIED:a:3"]],
    ["the paper a home needs, once it is there", [["HOME_NEEDS_PAPER", decided("a", "1")], ["HOME_VERIFIED", decided("a", "2")]], ["HOME_VERIFIED:a:1:2"]],
    ["what an ID check still needs", [["ID_CHECK_PAID", { checkId: "a" }], ["ID_CHECK_FAILED", { at: 1, checkId: "a" }], ["ID_OTHER_NAME", { at: 2, checkId: "a" }]], ["ID_OTHER_NAME:a:2"]],
    ["the document that was turned down", [["DOCUMENT_REJECTED", paper("funds")], ["BADGE_GRANTED", paper("funds")]], ["BADGE_GRANTED:funds"]],
    ["the alert before about the same search", [["SEARCH_ALERT", alert("a", "1")], ["SEARCH_ALERT", alert("b", "1")], ["SEARCH_ALERT", alert("a", "2")]], ["SEARCH_ALERT:a:2", "SEARCH_ALERT:b:1"]],
    ["the seller account's state before", [["SELLER_REJECTED", { decision: "1", reason: "No." }], ["SELLER_APPROVED", { decision: "2" }]], ["SELLER_APPROVED:2"]],
  ])("%s", (_, lines, left) => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    await tell(tx, userId, ...lines);
    expect(await bell(tx, userId)).toEqual(left);
  }));
});

describe("a line leaves alone", () => {
  it("new times, when another tour is cancelled", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    await tell(tx, userId, ["TOUR_PROPOSED", tour("a", "2")], ["TOUR_CANCELLED", tour("a", "1")]);
    expect(await bell(tx, userId)).toEqual(["TOUR_CANCELLED:1", "TOUR_PROPOSED:2"]);
  }));

  it("other chats, homes and badges, and other people", () => undone(async (tx) => {
    const [me, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await tell(tx, other, ["LOI_RECEIVED", letter("a", 1)]);
    await tell(tx, me, ["LOI_RECEIVED", letter("b", 1)], ["HOME_REJECTED", decided("b", "1")], ["DOCUMENT_REJECTED", paper("photo-id")]);
    await tell(tx, me, ["LOI_RECEIVED", letter("a", 2)], ["HOME_VERIFIED", decided("a", "2")], ["BADGE_GRANTED", paper("funds")]);
    expect(await bell(tx, me)).toHaveLength(6);
    expect(await bell(tx, other)).toHaveLength(1);
  }));

  it("what somebody has read", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    await tell(tx, userId, ["LOI_RECEIVED", letter("a", 1)]);
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId } });
    await tell(tx, userId, ["LOI_RECEIVED", letter("a", 2)]);
    expect(await bell(tx, userId)).toEqual(["LOI_RECEIVED:letter-a:1", "LOI_RECEIVED:letter-a:2"]);
  }));

  it("everything, when it is only said once more", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    await tell(tx, userId, ["DOCUMENT_REJECTED", paper("funds")]);
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId } });
    await tell(tx, userId, ["BADGE_GRANTED", paper("funds")], ["BADGE_ENDED", { ...paper("funds"), badgeId: "2" }], ["DOCUMENT_REJECTED", paper("funds")]);
    expect(await bell(tx, userId)).toEqual(["BADGE_ENDED:2", "DOCUMENT_REJECTED:funds:1"]);
  }));
});

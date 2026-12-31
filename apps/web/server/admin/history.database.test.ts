import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { historyHref, historyQuery, type HistoryQuery } from "../../lib/admin-history";
import { date, dayKey } from "../../lib/format";
import { audit } from "../audit";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, person, seller, undone, waitingDeal } from "../test/database";
import { approveDocument, endBadge, rejectDocument } from "../verification/badges";
import { documentCase } from "../verification/document-case";
import { homeCase } from "../verification/home-case";
import { approveHome, rejectHome } from "../verification/homes";
import { hideProfile, renamePerson, showProfile, suspendPerson } from "./accounts";
import { admin, buyerPaper, openReport, reportedMessage, reportedPage, sentHome } from "./fixtures.test-helper";
import { history, HISTORY_ROWS } from "./history";
import { endDeal } from "./open-deals";
import { personPage } from "./person";
import { actOnReport, dismissReport } from "./reports";

/** Whoever reads it, unless it matters who. */
const READER: string = randomUUID();
const page = (query: Partial<HistoryQuery>, reader = READER) => history({ before: "", kind: "", person: "", ...query }, reader);
const read = async (query: Partial<HistoryQuery>, reader?: string) => (await page(query, reader)).entries;
const sentences = async (query: Partial<HistoryQuery>, reader?: string) => (await read(query, reader)).map(({ after, before, by, it: thing }) => `${by.name} ${before}${thing?.name ?? ""}${after}`);
const day = (ahead: number) => dayKey(new Date(Date.now() + ahead * 86_400_000));
/** The database gives all entries of one transaction the same moment. */
const inOrder = (tx: Tx, actor: string) => tx.$executeRaw`
  UPDATE public."AdminAuditLog" log SET "createdAt" = log."createdAt" + ranked.place * interval '1 second'
  FROM (SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS place FROM public."AdminAuditLog" WHERE "actorUserId" = ${actor}::uuid) ranked WHERE ranked.id = log.id`;

describe("the history", () => {
  it("says every decision in a sentence, with the way to what it is about", () => undone(async (tx) => {
    const avery = await admin(tx, "Avery Hx");
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const { homeId, idPaper } = await sentHome(tx, deal.sellerId, { addressLine1: "12 Oak Street" });
    await approveHome(avery, { propertyId: homeId, seen: (await homeCase(homeId, avery))!.seen });
    await rejectHome(avery, { propertyId: homeId, reason: "MISTAKE", seen: (await homeCase(homeId, avery))!.seen });
    const letter = await buyerPaper(tx, { profileId: deal.profileId, userId: deal.buyerId });
    await approveDocument(avery, { covers: 900_000, documentId: letter, seen: (await documentCase(letter, avery))!.seen, validUntil: day(30) });
    const [badge] = (await personPage(deal.buyerId, avery))!.buyer!.badges;
    await endBadge(avery, { badgeId: badge!.id, reason: "ASKED" });
    const { reportId } = await reportedMessage(tx, deal);
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: (await openReport(reportId, avery)).seen });
    const place = { addressLine1: "5 Elm Street" };
    const other = await invite(tx, { profileId: deal.profileId, propertyId: await home(tx, deal.sellerId, place), sellerId: deal.sellerId });
    await endDeal(avery, { inviteId: other.inviteId, reason: "MISTAKE" });
    const profile = { buyerProfileId: deal.profileId };
    await hideProfile(avery, { ...profile, reason: "NOT_REAL", seen: (await personPage(deal.buyerId, avery))!.buyer!.seen });
    await hideProfile(avery, { ...profile, reason: "NOT_REAL", seen: (await personPage(deal.buyerId, avery))!.buyer!.seen });
    await showProfile(avery, { ...profile, seen: (await personPage(deal.buyerId, avery))!.buyer!.seen });
    await suspendPerson(avery, { reason: "MESSAGES", userId: deal.sellerId });
    await audit(tx, { action: "document.opened", actorId: avery, target: { id: idPaper, type: "document" } });

    expect((await sentences({ person: avery })).sort()).toEqual([
      `Avery Hx approved the pre-approval letter of Maya Rivera, which counts up to $900,000 until ${date(`${day(30)}T12:00:00Z`)}`, "Avery Hx dismissed the report about Nora Ellison",
      'Avery Hx ended the badge "Pre-approved" of Maya Rivera', "Avery Hx ended the invite from Nora Ellison to Maya Rivera for 5 Elm Street", "Avery Hx hid the buyer profile of Maya Rivera",
      "Avery Hx kept the buyer profile of Maya Rivera hidden", "Avery Hx made the buyer profile of Maya Rivera visible again", "Avery Hx suspended Nora Ellison and ended 1 chat",
      "Avery Hx took back the approval of 12 Oak Street, which waits for a decision again", "Avery Hx verified 12 Oak Street",
    ]);
    // Both of them have it in their own history.
    for (const id of [deal.buyerId, deal.sellerId]) expect(await sentences({ person: id })).toContain("Avery Hx ended the invite from Nora Ellison to Maya Rivera for 5 Elm Street");
    expect(await sentences({ kind: "opened", person: avery })).toEqual(["Avery Hx opened the photo ID for 12 Oak Street"]);
    expect((await read({ kind: "homes", person: avery })).map(({ it: thing, note }) => [thing!.href, note])).toEqual(expect.arrayContaining([
      [`/admin/homes/${homeId}`, null], [`/admin/homes/${homeId}`, "It was approved by mistake. We're looking at it again."],
    ]));
  }));

  it("finds what somebody did and what was done to them, by name or by account", () => undone(async (tx) => {
    const [avery, alex, nora, maya] = [await admin(tx, "Avery Hy"), await admin(tx, "Alex Hy"), await seller(tx, "Nora Hy"), await buyer(tx, "Maya Hy")];
    const { homeId } = await sentHome(tx, nora, { addressLine1: "14 Oak Street" });
    await approveHome(avery, { propertyId: homeId, seen: (await homeCase(homeId, avery))!.seen });
    await hideProfile(alex, { buyerProfileId: maya.profileId, reason: "NOT_REAL", seen: (await personPage(maya.userId, avery))!.buyer!.seen });
    expect(await sentences({ person: nora })).toEqual(["Avery Hy verified 14 Oak Street"]);
    expect(await sentences({ person: "alex hy" })).toEqual(["Alex Hy hid the buyer profile of Maya Hy"]);
    expect(await sentences({ person: "Hy" })).toHaveLength(2);
    expect(await page({ person: nora })).toMatchObject({ nobody: false, person: "Nora Hy" });
    // Nobody is called that, which is something else than somebody nothing was ever done about.
    expect(await page({ person: "nobody of that name" })).toEqual({ entries: [], next: null, nobody: true, person: "nobody of that name" });
    expect(await page({ person: await person(tx, ["BUYER"], "Quiet Hy") })).toMatchObject({ entries: [], nobody: false, person: "Quiet Hy" });
  }));

  it("says what became of a report, and what dismissing it after all showed again", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx, "Avery Hw"), await waitingDeal(tx)];
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const { reportId } = await reportedMessage(tx, deal);
    const page = await reportedPage(tx, deal);
    for (const [id, step, reason] of [[reportId, "HIDE", "MESSAGES"], [page, "HIDE_PROFILE", "NOT_REAL"]] as const) {
      await actOnReport(avery, { reason, reportId: id, seen: (await openReport(id, avery)).seen, steps: [step] });
      await dismissReport(avery, { reason: "WITHIN_RULES", reportId: id, seen: (await openReport(id, avery)).seen });
    }
    expect((await sentences({ kind: "reports", person: avery })).sort()).toEqual([
      "Avery Hw dismissed the report about Maya Rivera and showed the profile again", "Avery Hw dismissed the report about Nora Ellison and showed the message again",
      "Avery Hw hid the message after the report about Nora Ellison", "Avery Hw hid the profile after the report about Maya Rivera",
    ]);
    expect((await sentences({ kind: "people", person: avery })).sort()).toEqual(["Avery Hw hid the buyer profile of Maya Rivera", "Avery Hw made the buyer profile of Maya Rivera visible again"]);
  }));

  it("does not tell an admin that somebody has reported them", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx, "Avery Hr"), await waitingDeal(tx)];
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const { reportId } = await reportedMessage(tx, deal);
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: (await openReport(reportId, avery)).seen });
    await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: deal.sellerId } });
    expect(await sentences({ person: avery }, deal.sellerId)).toEqual([]);
    expect(await sentences({ person: avery }, deal.buyerId)).toEqual(["Avery Hr dismissed the report about Nora Ellison"]);
  }));

  // Somebody reads it a year later, when the seller has corrected the address and the buyer deleted the papers.
  it("still says what it was when the thing has changed or is gone", () => undone(async (tx) => {
    const [avery, nora, maya] = [await admin(tx, "Avery Hu"), await seller(tx, "Nora Hu"), await buyer(tx, "Maya Hu")];
    const { homeId } = await sentHome(tx, nora, { addressLine1: "14 Oak Street" });
    await approveHome(avery, { propertyId: homeId, seen: (await homeCase(homeId, avery))!.seen });
    await tx.sellerProperty.update({ data: { addressLine1: "99 Elm Street" }, where: { id: homeId } });
    const letter = await buyerPaper(tx, maya);
    await rejectDocument(avery, { documentId: letter, reason: "EXPIRED", seen: (await documentCase(letter, avery))!.seen });
    await tx.verificationDocument.delete({ where: { id: letter } });
    await renamePerson(avery, { name: "Maya Hu-Lee", seen: "Maya Hu", userId: maya.userId });
    for (const [action, type, details] of [
      ["home.rejected", "home", { address: "3 Gone Street", reason: "x" }], ["home.rejected", "home", { reason: "x" }], ["badge.ended", "badge", { badge: "VERIFIED_FUNDS", reason: "x" }],
      ["person.suspended", "user", { ended: 3 }], ["deal.ended", "invite", { reason: "x" }], ["report.dismissed", "report", {}],
    ] as const) await audit(tx, { action, actorId: avery, details, target: { id: "gone", type } });
    expect((await sentences({ person: avery })).sort()).toEqual([
      "Avery Hu changed the name of Maya Hu to Maya Hu-Lee", "Avery Hu dismissed a report", 'Avery Hu ended a badge "Verified funds"', "Avery Hu ended an invite",
      "Avery Hu rejected 3 Gone Street", "Avery Hu rejected a home", "Avery Hu rejected a pre-approval letter",
      "Avery Hu suspended somebody and ended 3 chats or invites", "Avery Hu verified 14 Oak Street",
    ]);
  }));

  it("words the names of earlier versions, and keeps what it does not know apart", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx, "Avery Hz"), await seller(tx, "Nora Hz")];
    const user = { id: nora, type: "user" };
    for (const [action, details] of [
      ["suspend_user", { reason: "Spam" }], ["seller_access_review", { notes: "Fine", status: "APPROVED" }], ["seller_access_review", { status: "SUSPENDED" }], ["message_sent", {}],
    ] as const) await audit(tx, { action, actorId: avery, details, target: user });
    await audit(tx, { action: "expire_badges", actorId: null, target: { id: "x", type: "system" } });
    expect((await sentences({ person: avery })).sort()).toEqual([
      "Avery Hz approved Nora Hz as a seller", "Avery Hz put the seller access of Nora Hz on hold", "Avery Hz suspended Nora Hz",
    ]);
    expect((await read({ person: avery })).map(({ note }) => note)).toEqual(expect.arrayContaining(["Spam", "Fine", null]));
    expect(await sentences({ kind: "other", person: avery })).toEqual(['Avery Hz did "message sent"']);
    expect((await sentences({ kind: "other" }))[0]).toBe('LiberDoor did "expire badges"');
  }));

  it("says which side somebody has added", () => undone(async (tx) => {
    const nora = await seller(tx, "Nora Hs");
    for (const side of ["BUYER", "SELLER"]) await audit(tx, { action: "person.side_added", actorId: nora, details: { side }, target: { id: nora, type: "user" } });
    expect((await sentences({ kind: "people", person: nora })).sort()).toEqual(["Nora Hs started buying, too", "Nora Hs started selling, too"]);
  }));

  it("says what testing mode gave and what it took back", () => undone(async (tx) => {
    const nora = await seller(tx, "Nora Hv");
    for (const [action, details] of [
      ["admin_role_preview_self_grant", {}], ["seller_access_preview_self_approval", {}],
      ["testing_mode.access_granted", { admin: true, seller: true }], ["testing_mode.access_granted", { admin: false, seller: true }],
    ] as const) await audit(tx, { action, actorId: nora, details, target: { id: nora, type: "user" } });
    await inOrder(tx, nora);
    await audit(tx, { action: "testing_mode.cleared", actorId: null, details: { badges: 0, homes: 1, sellers: 5 }, target: { id: "testing", type: "system" } });
    expect((await sentences({ person: nora })).sort()).toEqual([
      "Nora Hv got seller access from testing mode", "Nora Hv got seller access from testing mode",
      "Nora Hv got the admin role and seller access from testing mode", "Nora Hv got the admin role from testing mode",
    ]);
    expect(await sentences({ kind: "homes" })).toContain("LiberDoor took back what testing mode gave: 1 test home and 5 seller approvals");
  }));

  it("shows page after page without a gap or a double", () => undone(async (tx) => {
    const avery = await admin(tx, "Avery Hw");
    const nora = await person(tx, ["BUYER"], "Nora Hw");
    for (let index = 0; index < HISTORY_ROWS + 3; index += 1) await audit(tx, { action: "person.restored", actorId: avery, target: { id: nora, type: "user" } });
    await inOrder(tx, avery);
    const first = await page({ person: avery });
    const second = await page({ before: first.next!, person: avery });
    expect([first.entries.length, second.entries.length, second.next]).toEqual([HISTORY_ROWS, 3, null]);
    expect(new Set([...first.entries, ...second.entries].map(({ id }) => id)).size).toBe(HISTORY_ROWS + 3);
    expect(first.entries[0]!.at > second.entries[0]!.at).toBe(true);
  }));
});

it("reads its own addresses and leaves out what does not exist", () => {
  const query: HistoryQuery = { before: "cmj1abcd2efgh", kind: "homes", person: "faye finch" };
  expect(historyQuery(Object.fromEntries(new URL(historyHref(query), "http://x").searchParams))).toEqual(query);
  expect(historyQuery({ before: "'; drop", kind: "x", person: ["a", "b"] })).toEqual({ before: "", kind: "", person: "a" });
  expect(historyHref({})).toBe("/admin/history");
});

import { prisma } from "@liber/db";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, person, seller, undone, waitingDeal } from "../test/database";
import { admin, alone, buyerPaper, homePaper, minutesAgo, nobodyElse, reportedMessage, sentHome } from "./fixtures.test-helper";
import { caseFrame, caseHref, openedFrom, waitingCases, waitingCounts, waitingFor, waitingTotal } from "./waiting";

/** Only what this test made: the local site has cases of its own. */
async function mine(ids: string[], list: Parameters<typeof waitingCases>[0] = "all") {
  return (await waitingCases(list)).filter(({ id }) => ids.includes(id));
}
const counted = async () => (await prisma.$queryRaw<{ waiting: number }[]>`SELECT ${waitingFor()} AS waiting`)[0].waiting;

/** An admin has decided about them before. */
const pendingSeller = async (tx: Tx, ago = 0) => {
  const id = await person(tx, ["SELLER"], "Pending Seller");
  await tx.sellerAccess.upsert({ create: { reviewedAt: new Date(), status: "PENDING", userId: id }, update: { reviewedAt: new Date(), status: "PENDING" }, where: { userId: id } });
  await tx.$executeRaw`UPDATE public."SellerAccess" SET "updatedAt" = ${minutesAgo(ago)} WHERE "userId" = ${id}::uuid`;
  return id;
};

describe("what waits for an admin", () => {
  it("is one list of everything, urgent reports first, then the longest wait", () => undone(async (tx) => {
    await alone(tx);
    const before = { all: await counted(), lists: await waitingCounts() };
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const asking = await pendingSeller(tx, 300);
    const { homeId } = await sentHome(tx, deal.sellerId, { ago: 200 });
    const paper = await buyerPaper(tx, { profileId: deal.profileId, userId: deal.buyerId }, { ago: 100 });
    const hidden = await buyer(tx);
    await tx.buyerProfile.update({ data: { hiddenAt: minutesAgo(90), hiddenReason: "x", lastRefreshedAt: minutesAgo(50) }, where: { id: hidden.profileId } });
    const spam = await reportedMessage(tx, deal, { ago: 400, body: "Buy my course", category: "SPAM" });
    const threat = await reportedMessage(tx, deal, { ago: 1, body: "I know where you live", category: "HARASSMENT_OR_THREAT" });

    // Whoever has just come is nobody's work: their first verified home gives them their access.
    const newcomer = await person(tx, ["SELLER"]);
    await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: newcomer }, update: { status: "PENDING" }, where: { userId: newcomer } });
    const ids = [newcomer, asking, homeId, paper, hidden.profileId, spam.reportId, threat.reportId];
    const all = await mine(ids);
    expect(all.map(({ kind }) => kind)).toEqual(["REPORT", "REPORT", "SELLER", "HOME", "DOCUMENT", "PROFILE"]);
    expect(all.map(({ id }) => id)).toEqual([threat.reportId, spam.reportId, asking, homeId, paper, hidden.profileId]);
    expect(all.map(caseHref)).toEqual([
      `/admin/reports/${threat.reportId}`, `/admin/reports/${spam.reportId}`, `/admin/people/${asking}`, `/admin/homes/${homeId}`, `/admin/documents/${paper}`,
      `/admin/people/${hidden.userId}`,
    ]);
    expect(all[3].since.getTime()).toBeCloseTo(minutesAgo(200).getTime(), -4);

    const now = await waitingCounts();
    expect(now.all - before.lists.all).toBe(6);
    expect(await counted()).toBe(before.all + 6);
    expect({ documents: now.documents, homes: now.homes, profiles: now.profiles, reports: now.reports, sellers: now.sellers }).toEqual({
      documents: before.lists.documents + 1, homes: before.lists.homes + 1, profiles: before.lists.profiles + 1, reports: before.lists.reports + 2, sellers: before.lists.sellers + 1,
    });
    expect((await mine(ids, "homes")).map(({ id }) => id)).toEqual([homeId]);
  }));

  it("counts a home once, when both papers for its present address are there", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { homeId } = await sentHome(tx, sellerId);
    // A second try at one paper does not make it two decisions.
    await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    expect(await mine([homeId])).toHaveLength(1);
    await tx.sellerProperty.update({ data: { addressLine1: "9 Another Street", ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
    expect(await mine([homeId])).toEqual([]);

    const halfDone = await sentHome(tx, sellerId);
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: halfDone.idPaper } });
    const archived = await sentHome(tx, sellerId);
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: archived.homeId } });
    expect(await mine([halfDone.homeId, archived.homeId])).toEqual([]);
  }));

  it("shows only the newest paper of each kind", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const old = await buyerPaper(tx, maya, { ago: 60 });
    const funds = await buyerPaper(tx, maya, { ago: 30, type: "VERIFIED_FUNDS" });
    const current = await buyerPaper(tx, maya, { ago: 10 });
    expect((await mine([old, funds, current])).map(({ id }) => id)).toEqual([funds, current]);
    // A paper that was sent and decided later leaves nothing to decide about the older one.
    await tx.verificationDocument.update({ data: { reviewStatus: "REJECTED" }, where: { id: current } });
    expect((await mine([old, funds, current])).map(({ id }) => id)).toEqual([funds]);
    // One the buyer took back does.
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: current } });
    expect((await mine([old, funds, current])).map(({ id }) => id)).toEqual([old, funds]);
  }));

  it("asks again about a hidden profile only after the buyer changed it", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    await tx.buyerProfile.update({ data: { hiddenAt: new Date(), hiddenReason: "x", lastRefreshedAt: minutesAgo(5) }, where: { id: profileId } });
    expect(await mine([profileId])).toEqual([]);
    await tx.buyerProfile.update({ data: { lastRefreshedAt: new Date(Date.now() + 1_000) }, where: { id: profileId } });
    expect(await mine([profileId])).toHaveLength(1);
  }));

  it("leaves out what suspended people sent, but not the reports about them", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const { homeId } = await sentHome(tx, deal.sellerId);
    const { reportId } = await reportedMessage(tx, deal);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: deal.sellerId } });
    expect((await mine([homeId, reportId])).map(({ id }) => id)).toEqual([reportId]);
  }));

  it("does not ask admins about themselves, only the others", () => undone(async (tx) => {
    await alone(tx);
    const [alex, deal] = [await admin(tx, "Alex Kim"), await waitingDeal(tx)];
    const nora = deal.sellerId;
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const { homeId } = await sentHome(tx, nora);
    const { reportId } = await reportedMessage(tx, deal);
    const theirs = async (adminId?: string) => (await waitingCases("all", adminId)).map(({ id }) => id).filter((id) => [homeId, reportId].includes(id)).sort();
    const both = [homeId, reportId].sort();
    await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: nora } });
    expect([await theirs(nora), await theirs(alex), await theirs()]).toEqual([[], both, both]);
    expect([await waitingTotal(nora), (await waitingCounts(nora)).all]).toEqual(Array(2).fill(await waitingTotal(alex) - 2));
    expect((await caseFrame("homes", `/admin/homes/${homeId}`, nora)).at).toBe(0);
    await tx.user.update({ data: { roles: ["BUYER", "ADMIN"] }, where: { id: deal.buyerId } });
    expect(await theirs(deal.buyerId)).toEqual([homeId]); // the report is theirs
    // Of the only two admins, whoever is reported is not the one who could decide it.
    await nobodyElse(tx);
    for (const id of [deal.buyerId, nora]) await tx.user.update({ data: { roles: { push: "ADMIN" } }, where: { id } });
    expect([await theirs(deal.buyerId), await theirs(nora)]).toEqual([both, []]);
  }));
});

describe("going from case to case", () => {
  it("knows the place in the list and what follows, and comes round to the first", () => undone(async (tx) => {
    await alone(tx);
    // Later than everybody who may be waiting in this database already, so these three stand side by side at the end.
    const avery = await admin(tx);
    const sellers = [await pendingSeller(tx, -1_001), await pendingSeller(tx, -1_002), await pendingSeller(tx, -1_003)];
    const [first, second, last] = sellers.map((id) => `/admin/people/${id}`);
    const before = await caseFrame("sellers", first, avery);
    expect(await caseFrame("sellers", second, avery)).toEqual({ at: before.at + 1, list: "sellers", next: `${last}?show=sellers`, of: before.of, previous: `${first}?show=sellers` });
    const end = await caseFrame("sellers", last, avery);
    expect(end.at).toBe(end.of);
    expect(end.next).toMatch(/^\/admin\/people\/[0-9a-f-]{36}\?show=sellers$/);
    expect(end.next).not.toContain(sellers[2]);
    // Nothing comes before the one that has waited longest.
    expect(await caseFrame("sellers", end.next!.split("?")[0]!, avery)).toMatchObject({ at: 1, previous: null });
    // Decided already: no place in the list, and the first one that waits comes next.
    expect(await caseFrame("sellers", "/admin/people/gone", avery)).toMatchObject({ at: 0, next: expect.stringContaining("?show=sellers"), previous: null });
    // Only an address that names a list belongs to one.
    expect(await openedFrom("sellers", second, avery)).toEqual(await caseFrame("sellers", second, avery));
    expect([await openedFrom(undefined, second, avery), await openedFrom("everything", second, avery), await openedFrom(["all", "homes"], second, avery)]).toEqual([null, null, null]);
    expect(await waitingTotal(avery)).toBe((await waitingCounts(avery)).all);
  }));
});

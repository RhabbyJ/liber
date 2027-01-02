import { describe, expect, it } from "vitest";
import { buyerPaper, homePaper, minutesAgo } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { knownPhotoId } from "../homes/ownership";
import { buyer, home, person, seller, undone } from "../test/database";
import { KEPT_DAYS, removeOldPapers } from "./old-papers";

const daysAgo = (days: number) => minutesAgo(days * 24 * 60);
const run = () => removeOldPapers(Date.now() + 20_000);
/** Which of these still have their file. */
const kept = async (tx: Tx, papers: Record<string, string>) => {
  const rows = await tx.verificationDocument.findMany({ select: { fileRemovedAt: true, id: true }, where: { id: { in: Object.values(papers) } } });
  return Object.entries(papers).filter(([, id]) => rows.some((row) => row.id === id && !row.fileRemovedAt)).map(([name]) => name).sort();
};
const decided = (tx: Tx, id: string, days: number) => tx.verificationDocument.update({ data: { reviewedAt: daysAgo(days) }, where: { id } });

describe("papers nobody needs", () => {
  it("of a buyer go when they were taken back, refused or their badge is over for a month", () => undone(async (tx) => {
    const owner = await buyer(tx);
    const add = (status: "APPROVED" | "PENDING" | "REJECTED" | "WITHDRAWN") => buyerPaper(tx, owner, { ago: 200 * 24 * 60, status });
    const papers = {
      back: await add("WITHDRAWN"), counts: await add("APPROVED"), over: await add("APPROVED"), overLately: await add("APPROVED"), refused: await add("REJECTED"), refusedLately: await add("REJECTED"),
      waits: await add("PENDING"),
    };
    await decided(tx, papers.refused, KEPT_DAYS + 1);
    await decided(tx, papers.refusedLately, KEPT_DAYS - 1);
    for (const id of [papers.counts, papers.over, papers.overLately]) await decided(tx, id, 120);
    const badge = { badgeType: "PRE_APPROVED", buyerProfileId: owner.profileId, issuedAt: daysAgo(120), source: "Reviewed document" } as const;
    await tx.buyerBadge.create({ data: { ...badge, evidenceDocumentId: papers.counts, expiresAt: daysAgo(-5), status: "ACTIVE" } });
    await tx.buyerBadge.create({ data: { ...badge, endedAt: daysAgo(KEPT_DAYS + 1), evidenceDocumentId: papers.over, expiresAt: daysAgo(KEPT_DAYS + 1), status: "EXPIRED" } });
    await tx.buyerBadge.create({ data: { ...badge, endedAt: daysAgo(KEPT_DAYS - 1), evidenceDocumentId: papers.overLately, expiresAt: daysAgo(KEPT_DAYS - 1), status: "EXPIRED" } });
    await tx.verificationDocument.update({ data: { originalFilename: "maya-rivera-bank.pdf" }, where: { id: papers.refused } });

    await run();

    expect(await kept(tx, papers)).toEqual(["counts", "overLately", "refusedLately", "waits"]);
    // What was decided is still known, the name of the file is not.
    expect(await tx.verificationDocument.findUnique({ select: { originalFilename: true, reviewStatus: true }, where: { id: papers.refused } })).toEqual({ originalFilename: null, reviewStatus: "REJECTED" });
    expect(await tx.uploadSession.count({ where: { id: { in: [papers.back, papers.over, papers.refused] }, status: "UPLOADED" } })).toBe(3);
  }));

  it("of a home go a month after it was put away, and are not offered for another one", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const [away, awayLately, here] = [await home(tx, sellerId), await home(tx, sellerId), await home(tx, sellerId)];
    const papers = {
      away: await homePaper(tx, { homeId: away, sellerId }, "GOVERNMENT_ID", { ago: 90 * 24 * 60, status: "APPROVED" }),
      awayLately: await homePaper(tx, { homeId: awayLately, sellerId }, "PROPERTY_ADDRESS_PROOF", { ago: 90 * 24 * 60, status: "APPROVED" }),
      here: await homePaper(tx, { homeId: here, sellerId }, "PROPERTY_ADDRESS_PROOF", { ago: 90 * 24 * 60, status: "APPROVED" }),
      undecided: await homePaper(tx, { homeId: away, sellerId }, "PROPERTY_ADDRESS_PROOF", { ago: 90 * 24 * 60 }),
    };
    await tx.sellerProperty.update({ data: { archivedAt: daysAgo(KEPT_DAYS + 1) }, where: { id: away } });
    await tx.sellerProperty.update({ data: { archivedAt: daysAgo(KEPT_DAYS - 1) }, where: { id: awayLately } });
    const target = { homeId: here, version: 1 };
    expect(await knownPhotoId(sellerId, target)).not.toBeNull();
    await run();
    expect(await kept(tx, papers)).toEqual(["awayLately", "here"]);
    expect(await knownPhotoId(sellerId, target)).toBeNull();
  }));

  it("of a home go when nobody was asked to look at them for a month, or the other paper was refused that long ago", () => undone(async (tx) => {
    const [boss, sellerId] = [await person(tx, ["ADMIN"]), await seller(tx)];
    const homes = { draft: await home(tx, sellerId), refused: await home(tx, sellerId), refusedLately: await home(tx, sellerId), waits: await home(tx, sellerId) };
    const status = (id: string, ownershipVerificationStatus: "NOT_SUBMITTED" | "PENDING" | "REJECTED") => tx.sellerProperty.update({ data: { ownershipVerificationStatus }, where: { id } });
    const idFor = (homeId: string, days = 90) => homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID", { ago: days * 24 * 60 });
    const papers = {
      draft: await idFor(homes.draft), refused: await idFor(homes.refused), refusedLately: await idFor(homes.refusedLately), waits: await idFor(homes.waits),
    };
    await status(homes.draft, "NOT_SUBMITTED");
    await status(homes.waits, "PENDING");
    for (const [homeId, paper, days] of [[homes.refused, papers.refused, KEPT_DAYS + 1], [homes.refusedLately, papers.refusedLately, KEPT_DAYS - 1]] as const) {
      await status(homeId, "REJECTED");
      await tx.propertyVerificationDecision.create({
        data: { checklist: {}, decision: "REJECTED", governmentIdDocumentId: paper, notes: "No", propertyId: homeId, propertyIdentityVersion: 1, reviewedAt: daysAgo(days), reviewerUserId: boss },
      });
    }
    await run();
    expect(await kept(tx, papers)).toEqual(["refusedLately", "waits"]);
    // That there was one stays where somebody has decided with it.
    expect(await tx.verificationDocument.count({ where: { id: { in: [papers.draft, papers.refused] } } })).toBe(1);
  }));
});

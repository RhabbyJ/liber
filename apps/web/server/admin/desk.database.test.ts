import { expect, it } from "vitest";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, person, seller, undone, waitingDeal } from "../test/database";
import { deskCases } from "./desk";
import { admin, buyerPaper, minutesAgo, reportedMessage, reportedPage, sentHome } from "./fixtures.test-helper";

it("says of each decision whose it is, what it is about and where to decide it", () => undone(async (tx) => {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  // Older than anything that may wait in this database already, so that these are on the first page.
  const old = (day: number) => minutesAgo((9_000 + day) * 24 * 60);
  const { reportId } = await reportedMessage(tx, deal, { ago: 9_100 * 24 * 60, body: "Wire it to me" });
  const asking = await person(tx, ["SELLER"], "Paul Pending");
  await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: asking }, update: { reason: "Add your home first.", status: "PENDING" }, where: { userId: asking } });
  await tx.sellerAccess.update({ data: { reason: "Add your home first.", reviewedAt: old(6), updatedAt: old(5) }, where: { userId: asking } });
  const { homeId } = await sentHome(tx, deal.sellerId, { addressLine1: "12 Oak Street", city: "Burbank" });
  await tx.verificationDocument.updateMany({ data: { uploadedAt: old(4) }, where: { propertyId: homeId } });
  await tx.sellerProperty.update({ data: { authorityAttestedAt: old(4) }, where: { id: homeId } });
  const paper = await buyerPaper(tx, { profileId: deal.profileId, userId: deal.buyerId });
  await tx.verificationDocument.update({ data: { uploadedAt: old(3) }, where: { id: paper } });
  await tx.buyerProfile.update({ data: { hiddenAt: old(9), hiddenReason: "No phone numbers.", lastRefreshedAt: old(2) }, where: { id: deal.profileId } });
  await tx.user.update({ data: { name: null }, where: { id: deal.buyerId } });

  const avery = await admin(tx);
  const mine = (await deskCases("all", avery)).filter(({ id }) => [asking, deal.profileId, homeId, paper, reportId].includes(id));
  const { email } = await tx.user.findUniqueOrThrow({ select: { email: true }, where: { id: deal.buyerId } });
  expect(mine.map(({ detail, href, title, urgent, what }) => ({ detail, href, title, urgent, what }))).toEqual([
    { detail: '"Wire it to me"', href: `/admin/reports/${reportId}?show=all`, title: "Fraud or a scam", urgent: true, what: `${email} about Nora Ellison` },
    { detail: "Asked again. Last time: Add your home first.", href: `/admin/people/${asking}?show=all`, title: "Paul Pending", urgent: false, what: "Wants to sell" },
    { detail: undefined, href: `/admin/homes/${homeId}?show=all`, title: "12 Oak Street, Burbank", urgent: false, what: "Ownership papers from Nora Ellison" },
    { detail: undefined, href: `/admin/documents/${paper}?show=all`, title: email, urgent: false, what: "Pre-approval letter" },
    { detail: "Hidden before: No phone numbers.", href: `/admin/people/${deal.buyerId}?show=all`, title: email, urgent: false, what: "Changed a hidden profile" },
  ]);
  // Somebody who sells here and is an admin as well does not learn that they were reported.
  await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: deal.sellerId } });
  expect(JSON.stringify(await deskCases("reports", deal.sellerId))).not.toMatch(new RegExp(`${reportId}|Wire it`));
  expect(JSON.stringify(await deskCases("reports", avery))).toContain(reportId);
  expect((await deskCases("homes", avery)).find(({ id }) => id === homeId)?.href).toBe(`/admin/homes/${homeId}?show=homes`);
}));

it("shows of a reported page what its buyer wrote, if there is any text", () => undone(async (tx) => {
  const [avery, nora, wordy, quiet] = [await admin(tx), await seller(tx), await buyer(tx, "Maya Rivera", { bio: "Call me at five." }), await buyer(tx, "Quinn Quiet")];
  const ago = 9_100 * 24 * 60;
  const ids = [await reportedPage(tx, { profileId: wordy.profileId, sellerId: nora }, { ago, category: "FRAUD_OR_SCAM" }), await reportedPage(tx, { profileId: quiet.profileId, sellerId: nora }, { ago })];
  const cases = await deskCases("reports", avery);
  expect(ids.map((id) => cases.find((one) => one.id === id))).toMatchObject([
    { detail: '"Call me at five."', href: `/admin/reports/${ids[0]}?show=reports`, title: "Not a real buyer, or a scam", urgent: true, what: "Nora Ellison about Maya Rivera's buyer page" },
    { detail: undefined, title: "Contact details or ads in the text", urgent: false, what: "Nora Ellison about Quinn Quiet's buyer page" },
  ]);
}));

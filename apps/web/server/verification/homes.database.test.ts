import { prisma } from "@liber/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { suspendPerson } from "../admin/accounts";
import { admin, homePaper, logged, sentHome, told } from "../admin/fixtures.test-helper";
import { waitingCases } from "../admin/waiting";
import type { Tx } from "../core/db";
import { findDeals } from "../deals/deals";
import { home, refusal, seller, undone, waitingDeal } from "../test/database";
import { approveHome, homePapers, homeState, rejectHome, verifiedTwin, waitingTwin } from "./homes";

/** What the page of this home gave the admin. */
async function seen(tx: Tx, propertyId: string) {
  const row = await tx.sellerProperty.findUniqueOrThrow({ where: { id: propertyId } });
  return homeState(row, await homePapers(tx, row));
}
const ready = async (tx: Tx, propertyId: string) => (await tx.$queryRaw<unknown[]>`SELECT 1 FROM app_private.ready_homes WHERE property_id = ${propertyId}`).length > 0;
const papers = (tx: Tx, ids: string[]) => tx.verificationDocument.findMany({
  orderBy: { ownershipEvidenceKind: "asc" }, select: { rejectionReason: true, reviewedByUserId: true, reviewStatus: true }, where: { id: { in: ids } },
});

afterEach(() => vi.unstubAllEnvs());

it("is decided only where its papers can be opened, and taken back everywhere", () => undone(async (tx) => {
  const [avery, nora] = [await admin(tx), await seller(tx)];
  const [waiting, verified] = [await sentHome(tx, nora), await sentHome(tx, nora)];
  await approveHome(avery, { propertyId: verified.homeId, seen: await seen(tx, verified.homeId) });
  vi.stubEnv("VERCEL_ENV", "production");
  const page = { propertyId: waiting.homeId, seen: await seen(tx, waiting.homeId) };
  expect(await refusal(tx, () => approveHome(avery, page))).toMatchObject({ code: "UNAVAILABLE" });
  expect(await refusal(tx, () => rejectHome(avery, { ...page, reason: "PAPER_OLD" }))).toMatchObject({ code: "UNAVAILABLE" });
  await rejectHome(avery, { propertyId: verified.homeId, reason: "NEW_OWNER", seen: await seen(tx, verified.homeId) });
  expect(await ready(tx, verified.homeId)).toBe(false);
}));

it("waits as long as its seller is suspended, and an approval can be taken back even then", () => undone(async (tx) => {
  const [avery, nora] = [await admin(tx), await seller(tx)];
  const [waiting, verified] = [await sentHome(tx, nora), await sentHome(tx, nora)];
  await approveHome(avery, { propertyId: verified.homeId, seen: await seen(tx, verified.homeId) });
  await suspendPerson(avery, { reason: "MESSAGES", userId: nora });
  const page = { propertyId: waiting.homeId, seen: await seen(tx, waiting.homeId) };
  for (const decide of [() => approveHome(avery, page), () => rejectHome(avery, { ...page, reason: "PAPER_OLD" })]) {
    expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This account is suspended. Restore it first." });
  }
  await rejectHome(avery, { propertyId: verified.homeId, reason: "NEW_OWNER", seen: await seen(tx, verified.homeId) });
  expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: verified.homeId } })).toMatchObject({ ownershipVerificationStatus: "REJECTED" });
}));

it("is decided by somebody else than its owner", () => undone(async (tx) => {
  const [avery, alex] = [await seller(tx, "Avery Quinn"), await admin(tx, "Alex Kim")];
  await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: avery } });
  const { homeId } = await sentHome(tx, avery);
  const page = { propertyId: homeId, seen: await seen(tx, homeId) };
  for (const decide of [() => approveHome(avery, page), () => rejectHome(avery, { ...page, reason: "PAPER_OLD" })]) {
    expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This is your own. Another admin decides it." });
  }
  await approveHome(alex, page);
  expect(await ready(tx, homeId)).toBe(true);
}));

describe("approving a home", () => {
  it("verifies both papers and the home in one step, and tells the seller", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora, { addressLine1: "1200 Oak Street" });
    expect(await ready(tx, homeId)).toBe(false);
    expect(await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) })).toEqual({ name: "1200 Oak Street", owner: "Nora Ellison" });

    expect(await ready(tx, homeId)).toBe(true);
    expect(await papers(tx, [idPaper, addressPaper])).toEqual(Array(2).fill({ rejectionReason: null, reviewedByUserId: avery, reviewStatus: "APPROVED" }));
    const [decision, ...more] = await tx.propertyVerificationDecision.findMany({ where: { propertyId: homeId } });
    expect(more).toEqual([]);
    expect(decision).toMatchObject({ addressEvidenceDocumentId: addressPaper, decision: "APPROVED", governmentIdDocumentId: idPaper, propertyIdentityVersion: 1, reviewerUserId: avery });
    expect(await told(tx, nora)).toEqual([{ body: "We'll tell you when new buyers fit it.", href: `/?home=${homeId}`, title: "1200 Oak Street is verified", type: "HOME_VERIFIED" }]);
    expect(await logged(tx, homeId)).toMatchObject([{ action: "home.approved", actorUserId: avery, metadata: { address: "1200 Oak Street" } }]);
  }));

  it("does nothing for the second of two admins and says who was first", () => undone(async (tx) => {
    const [avery, alex, nora] = [await admin(tx), await admin(tx, "Alex Kim"), await seller(tx)];
    const { homeId } = await sentHome(tx, nora);
    const page = await seen(tx, homeId);
    await approveHome(avery, { propertyId: homeId, seen: page });
    expect(await refusal(tx, () => approveHome(alex, { propertyId: homeId, seen: page }))).toMatchObject({ code: "CONFLICT", message: "Avery already approved this home." });
    expect(await refusal(tx, () => rejectHome(alex, { propertyId: homeId, reason: "PAPER_OLD", seen: page }))).toMatchObject({ message: "Avery already approved this home." });
    expect(await told(tx, nora)).toHaveLength(1);
    expect(await logged(tx, homeId)).toHaveLength(1);
  }));

  it("gets the same answer when the browser asks a second time, and another one for another decision", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { homeId } = await sentHome(tx, nora, { addressLine1: "1200 Oak Street" });
    const waiting = { propertyId: homeId, seen: await seen(tx, homeId) };
    for (let times = 0; times < 2; times += 1) expect(await approveHome(avery, waiting)).toEqual({ name: "1200 Oak Street", owner: "Nora Ellison" });
    expect(await refusal(tx, () => rejectHome(avery, { ...waiting, reason: "PAPER_OLD" }))).toMatchObject({ code: "CONFLICT", message: "You already approved this home." });
    const verified = { propertyId: homeId, seen: await seen(tx, homeId) };
    for (let times = 0; times < 2; times += 1) expect(await rejectHome(avery, { ...verified, reason: "MISTAKE" })).toEqual({ name: "1200 Oak Street", owner: "Nora Ellison", takenBack: true });
    expect(await refusal(tx, () => rejectHome(avery, { ...verified, reason: "NEW_OWNER" }))).toMatchObject({ message: "You already took this approval back." });
    expect([await logged(tx, homeId), await tx.propertyVerificationDecision.findMany({ where: { propertyId: homeId } })].map(({ length }) => length)).toEqual([2, 2]);
    expect((await told(tx, nora)).map(({ title }) => title)).toEqual(["1200 Oak Street is no longer verified"]);
  }));

  it("is not possible for papers nobody has looked at", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { homeId, idPaper } = await sentHome(tx, nora, { ago: 10 });
    const page = await seen(tx, homeId);
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: idPaper } });
    await homePaper(tx, { homeId, sellerId: nora }, "GOVERNMENT_ID");
    expect(await refusal(tx, () => approveHome(avery, { propertyId: homeId, seen: page }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("changed after you opened it") });
    // With another address it is another home, and has not been sent.
    await tx.sellerProperty.update({ data: { addressLine1: "9 Another Street" }, where: { id: homeId } });
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) }))).toMatchObject({ message: "The seller hasn't sent this home for a review." });
  }));

  it("needs both papers, the seller's word and a home that is not archived", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const half = await sentHome(tx, nora);
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: half.addressPaper } });
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: half.homeId, seen: await seen(tx, half.homeId) }))).toMatchObject({ message: "One of the two papers is missing." });
    const silent = await sentHome(tx, nora);
    await tx.sellerProperty.update({
      data: { attestationVersion: null, authorityAttestedAt: null, authorityAttestedByUserId: null, authorityAttestedIdentityVersion: null }, where: { id: silent.homeId },
    });
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: silent.homeId, seen: await seen(tx, silent.homeId) }))).toMatchObject({ message: "The seller hasn't confirmed that this home is theirs to sell." });
    const archived = await sentHome(tx, nora);
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: archived.homeId } });
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: archived.homeId, seen: await seen(tx, archived.homeId) }))).toMatchObject({ message: "The seller has archived this home, so there is nothing to decide." });
    expect(await refusal(tx, () => approveHome(avery, { propertyId: "nothing", seen: "x" }))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("is refused while the same address is verified already, on whichever account", () => undone(async (tx) => {
    const [avery, nora, sam] = [await admin(tx), await seller(tx), await seller(tx, "Sam Ortiz")];
    const { homeId } = await sentHome(tx, nora, { addressLine1: "77 twin palms drive" });
    // Somebody who has it twice, from before that was noticed.
    const { homeId: again } = await sentHome(tx, nora, { addressLine1: "77 Twin Palms Dr." });
    const twin = await home(tx, sam, { addressLine1: "77 Twin Palms Dr" });
    const row = await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } });
    expect(await verifiedTwin(prisma, row)).toMatchObject({ id: twin, owner: { id: sam } });
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("There is a verified home at this address already.") });
    // The other approval was wrong, or the old owner is done with it.
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: twin } });
    await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) });
    expect(await ready(tx, homeId)).toBe(true);
    expect(await refusal(tx, async () => approveHome(avery, { propertyId: again, seen: await seen(tx, again) }))).toMatchObject({ code: "CONFLICT" });
  }));

  it("knows who else waits with the same address, but not somebody who is suspended", () => undone(async (tx) => {
    const [avery, nora, sam] = [await admin(tx), await seller(tx), await seller(tx, "Sam Ortiz")];
    const [noras, sams] = [await sentHome(tx, nora, { addressLine1: "77 Twin Palms Dr" }), await sentHome(tx, sam, { addressLine1: "77 twin palms drive" })];
    const twin = async () => waitingTwin(prisma, await tx.sellerProperty.findUniqueOrThrow({ where: { id: noras.homeId } }));
    expect(await twin()).toMatchObject({ id: sams.homeId, owner: { id: sam } });
    await suspendPerson(avery, { reason: "MESSAGES", userId: sam });
    expect(await twin()).toBeNull();
  }));

  it("ends a test approval, because now the home is verified", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { homeId } = await sentHome(tx, nora);
    await tx.sellerProperty.update({ data: { testApprovedVersion: 1 }, where: { id: homeId } });
    await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) });
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "APPROVED", testApprovedVersion: null });
  }));
});

describe("rejecting a home", () => {
  it("turns down only the paper that is wrong, and tells the seller why", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora, { addressLine1: "1200 Oak Street" });
    await rejectHome(avery, { note: "Yours is from 2019.", propertyId: homeId, reason: "PAPER_OLD", seen: await seen(tx, homeId) });
    const reason = "The bill or tax statement is too old. Send a recent one. Yours is from 2019.";
    expect(await papers(tx, [idPaper, addressPaper])).toEqual([
      { rejectionReason: null, reviewedByUserId: null, reviewStatus: "PENDING" }, { rejectionReason: reason, reviewedByUserId: avery, reviewStatus: "REJECTED" },
    ]);
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "REJECTED" });
    expect(await tx.propertyVerificationDecision.findMany({ where: { propertyId: homeId } })).toMatchObject([{ decision: "REJECTED", notes: reason }]);
    expect(await told(tx, nora)).toMatchObject([{ body: reason, title: "1200 Oak Street isn't verified yet" }]);
    expect(await logged(tx, homeId)).toMatchObject([{ action: "home.rejected", metadata: { address: "1200 Oak Street", reason } }]);
  }));

  it("turns down both when they don't fit together", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora);
    await rejectHome(avery, { propertyId: homeId, reason: "ID_NAME", seen: await seen(tx, homeId) });
    expect((await papers(tx, [idPaper, addressPaper])).map(({ reviewStatus }) => reviewStatus)).toEqual(["REJECTED", "REJECTED"]);
  }));

  // The seller reads one reason, so only one paper can be the one they have to send again.
  it("takes the no from the first paper when a new reason is about the other one", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora);
    await rejectHome(avery, { propertyId: homeId, reason: "ID_INVALID", seen: await seen(tx, homeId) });
    await rejectHome(avery, { propertyId: homeId, reason: "PAPER_ADDRESS", seen: await seen(tx, homeId) });
    expect(await papers(tx, [idPaper, addressPaper])).toEqual([
      { rejectionReason: null, reviewedByUserId: null, reviewStatus: "PENDING" },
      { rejectionReason: "The bill or tax statement shows another address.", reviewedByUserId: avery, reviewStatus: "REJECTED" },
    ]);
    expect((await told(tx, nora)).map(({ body }) => body)).toEqual(["The bill or tax statement shows another address."]);
  }));

  it("puts a home that was approved by mistake back on the desk, with papers nobody has decided", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora, { addressLine1: "1200 Oak Street" });
    await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) });
    expect(await rejectHome(avery, { propertyId: homeId, reason: "MISTAKE", seen: await seen(tx, homeId) })).toEqual({ name: "1200 Oak Street", owner: "Nora Ellison", takenBack: true });
    expect(await ready(tx, homeId)).toBe(false);
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "PENDING" });
    expect(await papers(tx, [idPaper, addressPaper])).toEqual(Array(2).fill({ rejectionReason: null, reviewedByUserId: null, reviewStatus: "PENDING" }));
    expect((await waitingCases("homes")).map(({ id }) => id)).toContain(homeId);
    expect((await told(tx, nora)).at(-1)).toMatchObject({
      body: "It was approved by mistake. We're looking at it again. Invites and chats for this home are on hold until it is verified again.", title: "1200 Oak Street is no longer verified",
    });
    // Whoever decides next has the same papers, and can say no to them like to any others.
    await rejectHome(avery, { propertyId: homeId, reason: "PAPER_OWNER", seen: await seen(tx, homeId) });
    expect((await papers(tx, [idPaper, addressPaper])).map(({ reviewStatus }) => reviewStatus)).toEqual(["PENDING", "REJECTED"]);
  }));

  it("loses a wrong approval in the archive as well, or it would come back verified", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { homeId } = await sentHome(tx, nora);
    await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    expect(await rejectHome(avery, { propertyId: homeId, reason: "ID_WRONG", seen: await seen(tx, homeId) })).toMatchObject({ takenBack: true });
    await tx.sellerProperty.update({ data: { archivedAt: null }, where: { id: homeId } });
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "REJECTED", ready: false });
  }));

  it("asks for only the one paper that turned out to be wrong when an approval is taken back", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora);
    await approveHome(avery, { propertyId: homeId, seen: await seen(tx, homeId) });
    await rejectHome(avery, { propertyId: homeId, reason: "ID_WRONG", seen: await seen(tx, homeId) });
    expect((await papers(tx, [idPaper, addressPaper])).map(({ reviewStatus }) => reviewStatus)).toEqual(["REJECTED", "PENDING"]);
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "REJECTED" });
    // With another reason it is the same news: the home was verified, and what it was used for waits.
    await rejectHome(avery, { propertyId: homeId, reason: "PAPER_OLD", seen: await seen(tx, homeId) });
    expect(await told(tx, nora)).toMatchObject([{
      body: "The bill or tax statement is too old. Send a recent one. Invites and chats for this home are on hold until it is verified again.", title: expect.stringContaining("is no longer verified"),
    }]);
  }));

  it("can be changed into an approval, and an approval can be taken back and given again", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { inviteId, propertyId, sellerId } = await waitingDeal(tx);
    await homePaper(tx, { homeId: propertyId, sellerId }, "GOVERNMENT_ID", { status: "APPROVED" });
    await homePaper(tx, { homeId: propertyId, sellerId }, "PROPERTY_ADDRESS_PROOF", { status: "APPROVED" });
    expect(await rejectHome(avery, { propertyId, reason: "NEW_OWNER", seen: await seen(tx, propertyId) })).toMatchObject({ takenBack: true });
    // What was begun waits, it does not end.
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: "HOME", phase: "WAITING" }]);
    await approveHome(avery, { propertyId, seen: await seen(tx, propertyId) });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: null, phase: "WAITING" }]);
    await rejectHome(avery, { propertyId, reason: "MISTAKE", seen: await seen(tx, propertyId) });
    await approveHome(avery, { propertyId, seen: await seen(tx, propertyId) });
    expect((await told(tx, sellerId)).map(({ type }) => type)).toEqual(["HOME_VERIFIED"]); // the bell says how things stand
    expect((await logged(tx, propertyId)).map(({ action }) => action)).toEqual(["home.approval_ended", "home.approved", "home.approval_ended", "home.approved"]);
  }));

  it("takes back an approval from before both papers were asked for", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const propertyId = await home(tx, nora);
    // There is nothing to look at once more.
    expect(await refusal(tx, async () => rejectHome(avery, { propertyId, reason: "MISTAKE", seen: await seen(tx, propertyId) }))).toMatchObject({
      code: "CONFLICT", message: "One of the two papers is missing, so there is nothing to look at again. Choose another reason.",
    });
    await rejectHome(avery, { propertyId, reason: "NEW_OWNER", seen: await seen(tx, propertyId) });
    expect(await ready(tx, propertyId)).toBe(false);
    expect(await told(tx, nora)).toMatchObject([{ body: expect.stringContaining("The home has a new owner."), type: "HOME_UNVERIFIED" }]);
  }));
});

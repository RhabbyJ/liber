import { describe, expect, it } from "vitest";
import { hideProfile, profileState } from "../admin/accounts";
import { block } from "../blocks/actions";
import { as, buyer, form, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { reportBuyer } from "./actions";

const SCAM = { category: "FRAUD_OR_SCAM", details: "" };

describe("reporting a buyer", () => {
  it("keeps what the page said, once, whatever the buyer writes afterwards", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx, "Pia Pretender", { bio: "Call me at five." });
    const [nora, theo] = [await seller(tx), await seller(tx, "Theo Marsh")];
    const report = (who: string, fields = {}) => as(who, () => reportBuyer(null, form({ buyerProfileId: profileId, ...SCAM, ...fields })));
    const answer = { data: { blocked: false }, message: "Reported. We'll look at it.", ok: true };
    expect(await report(nora, { details: "The same words as on three other pages." })).toEqual(answer);
    expect(await report(nora, { category: "SPAM" })).toEqual(answer);
    expect(await report(theo, { category: "SPAM" })).toEqual(answer);

    await tx.buyerProfile.update({ data: { bio: "I look for a quiet street." }, where: { id: profileId } });
    const kept = await tx.messageReport.findMany({ orderBy: { createdAt: "asc" }, where: { buyerProfileId: profileId } });
    expect(kept.map(({ category, reporterUserId, status }) => [reporterUserId, category, status])).toEqual(expect.arrayContaining([[nora, "FRAUD_OR_SCAM", "OPEN"], [theo, "SPAM", "OPEN"]]));
    expect(kept).toHaveLength(2);
    const first = kept.find(({ reporterUserId }) => reporterUserId === nora)!;
    expect(first).toMatchObject({ conversationId: null, details: "The same words as on three other pages.", evidenceBodySnapshot: null, messageId: null, reportedUserId: userId });
    expect(first.evidenceContext).toEqual(expect.arrayContaining([{ key: "bio", label: "Text", value: "Call me at five." }]));
    expect(JSON.stringify(first.evidenceContext)).toContain("Up to $1,200,000");

    // Once somebody has decided, it can be reported again.
    const admin = await person(tx, ["ADMIN"]);
    await tx.messageReport.update({ data: { resolution: "Fine.", reviewedAt: new Date(), reviewedByUserId: admin, status: "DISMISSED" }, where: { id: first.id } });
    await report(nora);
    expect(await tx.messageReport.count({ where: { buyerProfileId: profileId, reporterUserId: nora } })).toBe(2);
  }));

  it("blocks as well when asked to, and ends what is open", () => undone(async (tx) => {
    const { buyerId, inviteId, profileId, sellerId } = await waitingDeal(tx);
    const both = (who: string) => as(who, () => reportBuyer(null, form({ block: "on", buyerProfileId: profileId, ...SCAM })));
    const answer = { data: { blocked: true }, message: "Reported and blocked. We'll look at it.", ok: true };
    expect(await both(sellerId)).toEqual(answer);
    expect((await tx.invite.findUniqueOrThrow({ where: { id: inviteId } })).endReason).toBe("BLOCKED");
    // Sent once more, because the answer got lost on its way.
    expect(await both(sellerId)).toEqual(answer);
    expect(await tx.messageReport.count({ where: { buyerProfileId: profileId } })).toBe(1);
    // Whoever was blocked by the buyer learns nothing from it.
    const theo = await seller(tx, "Theo Marsh");
    await as(theo, () => reportBuyer(null, form({ buyerProfileId: profileId, ...SCAM })));
    await tx.userBlock.create({ data: { blockedUserId: theo, blockerUserId: buyerId } });
    expect(await both(theo)).toMatchObject({ code: "NOT_FOUND", ok: false });
  }));

  it("is only for sellers who can open the page, and all others hear the same", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const nora = await seller(tx);
    const report = (who: string, id = profileId) => as(who, () => reportBuyer(null, form({ buyerProfileId: id, ...SCAM })));
    const waiting = await person(tx, ["SELLER"]);
    const other = await buyer(tx, "Paul Other");
    const admin = await person(tx, ["ADMIN"]);
    for (const who of [waiting, other.userId, userId, admin]) expect(await report(who)).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await report(nora, "nobody")).toMatchObject({ code: "NOT_FOUND" });
    expect(await as(nora, () => reportBuyer(null, form({ buyerProfileId: profileId })))).toMatchObject({ code: "INVALID", errors: { category: "Choose what is wrong." } });
    expect(await as(nora, () => reportBuyer(null, form({ buyerProfileId: profileId, category: "HARASSMENT_OR_THREAT" })))).toMatchObject({ code: "INVALID" });
    // "Something else" alone would leave the reviewer guessing.
    expect(await as(nora, () => reportBuyer(null, form({ buyerProfileId: profileId, category: "OTHER", details: " " })))).toMatchObject({ code: "INVALID", errors: { details: "Say in a few words what is wrong." } });

    await as(nora, () => block(null, form({ buyerProfileId: profileId })));
    expect(await report(nora)).toMatchObject({ code: "NOT_FOUND" });
    const theo = await seller(tx, "Theo Marsh");
    await hideProfile(admin, { buyerProfileId: profileId, reason: "NOT_REAL", seen: profileState(await tx.buyerProfile.findUniqueOrThrow({ where: { id: profileId } })) });
    expect(await report(theo)).toMatchObject({ code: "NOT_FOUND" });
    expect(await tx.messageReport.count({ where: { buyerProfileId: profileId } })).toBe(0);
  }));

  it("is about a page or a message, never about both or neither, and stays as it was written", () => undone(async (tx) => {
    const { conversationId, profileId, sellerId } = await waitingDeal(tx);
    const said = [{ key: "bio", label: "Text", value: "Hello" }];
    const write = (data: object) => tx.messageReport.create({
      data: { buyerProfileId: profileId, category: "SPAM", evidenceContext: said, reportedUserId: sellerId, reporterUserId: sellerId, ...data } as Parameters<typeof tx.messageReport.create>[0]["data"],
    });
    for (const wrong of [{ evidenceBodySnapshot: "Hello" }, { evidenceContext: {} }, { conversationId }, { reporterUserId: await person(tx, ["SELLER"]) }]) {
      expect((await refusal(tx, () => write(wrong))).message).toMatch(/about_check|unavailable/);
    }
    // Whoever is named, it is the person whose page it is.
    const { id, reportedUserId } = await write({});
    expect(reportedUserId).toBe((await tx.buyerProfile.findUniqueOrThrow({ where: { id: profileId } })).userId);
    expect((await refusal(tx, () => tx.messageReport.update({ data: { evidenceContext: [] }, where: { id } }))).message).toContain("immutable");
    expect((await refusal(tx, () => write({}))).message).toMatch(/Unique|waiting_profile/);
  }));
});

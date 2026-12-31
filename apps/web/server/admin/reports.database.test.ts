import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, findDeals, lockMyDeal } from "../deals/deals";
import { buyer, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { hideProfile, showProfile, suspendPerson } from "./accounts";
import { admin, logged, nobodyElse, openReport, reportedMessage, reportedPage, told } from "./fixtures.test-helper";
import { factsAbout } from "./known";
import { personPage } from "./person";
import { reportCase } from "./report-case";
import { actOnReport, dismissReport, reportState, showMessage, tellOfReport } from "./reports";
import { waitingCases } from "./waiting";

afterEach(() => vi.unstubAllEnvs());

const state = async (tx: Tx, id: string) => reportState(await tx.messageReport.findUniqueOrThrow({
  select: { buyerProfile: { select: { hiddenAt: true, lastRefreshedAt: true } }, message: { select: { moderationStatus: true } }, reviewedAt: true, status: true }, where: { id },
}));
const row = (tx: Tx, id: string) => tx.messageReport.findUniqueOrThrow({ include: { message: true }, where: { id } });

async function reported(tx: Tx) {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  return { ...deal, ...await reportedMessage(tx, deal), avery: await admin(tx) };
}

describe("a report", () => {
  it("is dismissed with a reason only admins read, and whoever reported hears it was looked at", () => undone(async (tx) => {
    const { avery, buyerId, reportId, sellerId } = await reported(tx);
    expect(await dismissReport(avery, { reason: "MISUNDERSTANDING", reportId, seen: await state(tx, reportId) })).toEqual({ name: "Nora Ellison", shown: null });
    expect(await row(tx, reportId)).toMatchObject({ resolution: "The two of them misunderstood each other.", reviewedByUserId: avery, status: "DISMISSED" });
    // They wrote about money, so they are reminded what to look out for, whatever was decided.
    expect((await told(tx, buyerId)).at(-1)).toMatchObject({ body: expect.stringContaining("Never send money"), title: "Your report was reviewed", type: "REPORT_RESOLVED" });
    expect((await told(tx, sellerId)).map(({ type }) => type)).not.toContain("REPORT_RESOLVED");
    expect(await logged(tx, reportId)).toMatchObject([{ action: "report.dismissed" }]);
  }));

  it("hides the message, and can show it again", () => undone(async (tx) => {
    const { avery, inviteId, reportId } = await reported(tx);
    expect(await actOnReport(avery, { reason: "OUTSIDE_PAYMENT", reportId, seen: await state(tx, reportId), steps: ["HIDE"] })).toMatchObject({ what: "hid the message" });
    expect(await row(tx, reportId)).toMatchObject({
      evidenceBodySnapshot: "Pay me outside of LiberDoor", message: { moderationStatus: "REDACTED" }, resolution: "Hid the message. Asking for money or a deal outside of LiberDoor.", status: "ACTIONED",
    });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ phase: "OPEN" }]);
    const hidden = await state(tx, reportId);
    for (let times = 0; times < 2; times += 1) await showMessage(avery, { reportId, seen: hidden });
    expect(await row(tx, reportId)).toMatchObject({ message: { moderationStatus: "ALLOWED" }, status: "ACTIONED" });
    // Whoever still has the page from before open: nobody has decided anything since, the message is another one.
    expect(await refusal(tx, () => dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: hidden }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("This changed after you opened it.") });
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.acted", "report.message_shown"]);
  }));

  it("tells the writer of a message that was hidden why, and never that somebody reported it", () => undone(async (tx) => {
    const { avery, buyerId, conversationId, reportId, sellerId } = await reported(tx);
    const hide = async () => actOnReport(avery, { note: "Ask us first.", reason: "OUTSIDE_PAYMENT", reportId, seen: await state(tx, reportId), steps: ["HIDE"] });
    await hide();
    const news = (await told(tx, sellerId)).at(-1)!;
    expect(news).toMatchObject({ href: `/messages/${conversationId}`, title: "We removed a message you wrote", type: "MESSAGE_REMOVED" });
    expect(news.body).toContain("Asking for money or a deal outside of LiberDoor. Ask us first.");
    expect(JSON.stringify(news)).not.toMatch(/report|Maya|Avery/i);
    expect((await told(tx, buyerId)).map(({ type }) => type)).not.toContain("MESSAGE_REMOVED");
    // Shown again and hidden again is news again.
    await showMessage(avery, { reportId, seen: await state(tx, reportId) });
    await hide();
    expect((await told(tx, sellerId)).filter(({ type }) => type === "MESSAGE_REMOVED")).toHaveLength(2);
  }));

  it("never tells the writer of a hidden message where the home is now", () => undone(async (tx) => {
    const { avery, inviteId, propertyId, reportId, sellerId } = await reported(tx);
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "HOME_CHANGED" });
    const { addressLine1: before } = await tx.sellerProperty.update({ data: {}, where: { id: propertyId } });
    await tx.sellerProperty.update({ data: { addressLine1: "77 Secret Lane" }, where: { id: propertyId } });
    await actOnReport(avery, { reason: "MESSAGES", reportId, seen: await state(tx, reportId), steps: ["HIDE"] });
    const { body } = (await told(tx, sellerId)).find(({ type }) => type === "MESSAGE_REMOVED")!;
    expect(body).toContain(before);
    expect(body).not.toContain("Secret");
  }));

  it("ends the chat for both, without naming anybody", () => undone(async (tx) => {
    const { avery, buyerId, inviteId, reportId, sellerId } = await reported(tx);
    await actOnReport(avery, { reason: "MESSAGES", reportId, seen: await state(tx, reportId), steps: ["HIDE", "END"] });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ endReason: "ADMIN", phase: "ENDED" }]);
    expect((await row(tx, reportId)).resolution).toBe("Hid the message and ended the chat. Messages that go against our rules.");
    for (const id of [buyerId, sellerId]) expect((await told(tx, id)).find(({ type }) => type === "DEAL_ENDED")).toMatchObject({ title: expect.stringMatching(/^The chat about .+ has ended$/) });
  }));

  it("suspends the person, which ends the chat by itself", () => undone(async (tx) => {
    const { avery, inviteId, reportId, sellerId } = await reported(tx);
    expect(await actOnReport(avery, { note: "We asked twice.", reason: "OUTSIDE_PAYMENT", reportId, seen: await state(tx, reportId), steps: ["HIDE", "END", "SUSPEND"] }))
      .toMatchObject({ what: "hid the message and suspended the person" });
    expect(await tx.user.findUniqueOrThrow({ where: { id: sellerId } })).toMatchObject({ status: "SUSPENDED", suspendedReason: "Asking for money or a deal outside of LiberDoor. We asked twice." });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ phase: "ENDED" }]);
    expect((await logged(tx, sellerId)).map(({ action }) => action)).toEqual(["person.suspended"]);
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.acted"]);
    // There is one thing to hear, and it comes by email.
    expect((await told(tx, sellerId)).map(({ type }) => type)).not.toContain("MESSAGE_REMOVED");
  }));

  it("takes all steps or none", () => undone(async (tx) => {
    const { avery, inviteId, reportId, sellerId } = await reported(tx);
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "CLOSED_BY_SELLER" });
    const page = await state(tx, reportId);
    expect(await refusal(tx, () => actOnReport(avery, { reason: "MESSAGES", reportId, seen: page, steps: ["HIDE", "END"] }))).toMatchObject({ message: "This chat has ended already. Choose another step." });
    expect(await row(tx, reportId)).toMatchObject({ message: { moderationStatus: "ALLOWED" }, status: "OPEN" });
    await actOnReport(avery, { reason: "MESSAGES", reportId, seen: page, steps: ["HIDE"] });
  }));

  it("is decided once: the second admin hears who was first, and nobody is suspended twice", () => undone(async (tx) => {
    const { avery, buyerId, reportId, sellerId } = await reported(tx);
    const [alex, page] = [await admin(tx, "Alex Kim"), await state(tx, reportId)];
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: page });
    expect(await refusal(tx, () => actOnReport(alex, { reason: "MESSAGES", reportId, seen: page, steps: ["SUSPEND"] }))).toMatchObject({ code: "CONFLICT", message: "Avery already decided this report." });
    expect(await tx.user.findUniqueOrThrow({ where: { id: sellerId } })).toMatchObject({ status: "ACTIVE" });
    expect(await refusal(tx, () => dismissReport(alex, { reason: "WITHIN_RULES", reportId, seen: page }))).toMatchObject({ message: "Avery already decided this report." });
    expect((await told(tx, buyerId)).filter(({ type }) => type === "REPORT_RESOLVED")).toHaveLength(1);
  }));

  it("gets the same answer when the browser asks a second time, and another one for another decision", () => undone(async (tx) => {
    const { avery, buyerId, reportId, sellerId } = await reported(tx);
    const waiting = { reportId, seen: await state(tx, reportId) };
    for (let times = 0; times < 2; times += 1) {
      expect(await actOnReport(avery, { ...waiting, reason: "MESSAGES", steps: ["END", "HIDE"] })).toEqual({ name: "Nora Ellison", person: sellerId, what: "hid the message and ended the chat" });
    }
    expect(await refusal(tx, () => actOnReport(avery, { ...waiting, reason: "MESSAGES", steps: ["HIDE"] }))).toMatchObject({ code: "CONFLICT", message: "You already decided this report." });
    const decided = { reportId, seen: await state(tx, reportId) };
    for (let times = 0; times < 2; times += 1) expect(await dismissReport(avery, { ...decided, reason: "DEALT_WITH" })).toEqual({ name: "Nora Ellison", shown: "message" });
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.acted", "report.dismissed"]);
    expect((await told(tx, buyerId)).map(({ type }) => type)).toEqual(expect.arrayContaining(["DEAL_ENDED", "REPORT_RESOLVED"]));
  }));

  it("can be decided another way later, and dismissing it shows the message again", () => undone(async (tx) => {
    const { avery, buyerId, reportId } = await reported(tx);
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: await state(tx, reportId) });
    await actOnReport(avery, { reason: "MESSAGES", reportId, seen: await state(tx, reportId), steps: ["HIDE"] });
    expect(await row(tx, reportId)).toMatchObject({ message: { moderationStatus: "REDACTED" }, status: "ACTIONED" });
    expect(await dismissReport(avery, { note: "I read it wrongly.", reason: "OTHER", reportId, seen: await state(tx, reportId) })).toEqual({ name: "Nora Ellison", shown: "message" });
    expect(await row(tx, reportId)).toMatchObject({ message: { moderationStatus: "ALLOWED" }, resolution: "I read it wrongly.", status: "DISMISSED" });
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.dismissed", "report.acted", "report.dismissed"]);
    // Told once, however often it is looked at.
    expect((await told(tx, buyerId)).filter(({ type }) => type === "REPORT_RESOLVED")).toHaveLength(1);
  }));

  it("is for somebody else when it is about the admin who looks", () => undone(async (tx) => {
    const { avery, reportId, sellerId } = await reported(tx);
    await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: sellerId } });
    const seen = await state(tx, reportId);
    expect(await reportCase(reportId, sellerId)).toBeNull();
    for (const decision of [() => dismissReport(sellerId, { reason: "WITHIN_RULES", reportId, seen }), () => actOnReport(sellerId, { reason: "MESSAGES", reportId, seen, steps: ["HIDE"] }), () => showMessage(sellerId, { reportId, seen })]) {
      expect(await refusal(tx, decision)).toMatchObject({ message: "This report is about you. Another admin decides it." });
    }
    expect((await openReport(reportId, avery)).status).toBe("OPEN");
  }));

  it("is for somebody else when the admin who looks has reported it", () => undone(async (tx) => {
    const { avery, buyerId, reportId } = await reported(tx);
    await tx.user.update({ data: { roles: ["BUYER", "ADMIN"] }, where: { id: buyerId } });
    const seen = await state(tx, reportId);
    expect(await openReport(reportId, buyerId)).toMatchObject({ mine: true, status: "OPEN" });
    expect(await refusal(tx, () => actOnReport(buyerId, { reason: "MESSAGES", reportId, seen, steps: ["SUSPEND"] }))).toMatchObject({ code: "CONFLICT", message: "This is your own. Another admin decides it." });
    expect(await openReport(reportId, avery)).toMatchObject({ mine: false });
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen });
  }));

  it("between the only two admins is decided by the one who made it", () => undone(async (tx) => {
    const { buyerId, reportId, sellerId } = await reported(tx);
    await nobodyElse(tx);
    for (const id of [buyerId, sellerId]) await tx.user.update({ data: { roles: { push: "ADMIN" } }, where: { id } });
    expect(await openReport(reportId, buyerId)).toMatchObject({ mine: false });
    expect(await reportCase(reportId, sellerId)).toBeNull();
    const decision = { reason: "MESSAGES", reportId, seen: await state(tx, reportId), steps: ["HIDE" as const] };
    expect(await refusal(tx, () => actOnReport(sellerId, decision))).toMatchObject({ message: "This report is about you. Another admin decides it." });
    expect(await actOnReport(buyerId, decision)).toMatchObject({ what: "hid the message" });
  }));
});

describe("what LiberDoor knows about a reported person", () => {
  it("is what it has checked, and how they used it", () => undone(async (tx) => {
    const { avery, profileId, reportId, sellerId } = await reported(tx);
    expect((await reportCase(reportId, avery))!.facts).toEqual(["1 verified home", "1 invite sent, 1 answered"]);
    const page = await reportedPage(tx, { profileId, sellerId });
    await tx.buyerBadge.createMany({
      data: [
        { badgeType: "PRE_APPROVED", buyerProfileId: profileId, expiresAt: new Date("2099-03-15T20:00:00Z") },
        { badgeType: "VERIFIED_FUNDS", buyerProfileId: profileId, isTest: true },
        { badgeType: "VERIFIED_IDENTITY", buyerProfileId: profileId, endedAt: new Date(), status: "REVOKED" },
      ],
    });
    expect((await reportCase(page, avery))!.facts).toEqual(["Pre-approved until Mar\u00a015,\u00a02099", "1 invite received, 1 answered"]);
    for (const name of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]) vi.stubEnv(name, "placeholder");
    expect((await reportCase(page, avery))!.facts[0]).toBe("ID check: not begun");
    expect(await factsAbout(await person(tx, ["SELLER"]), "Seller")).toEqual(["ID check: not begun", "No verified home", "0 invites sent"]);
  }));
});

describe("an urgent report", () => {
  it("is told at once to every admin who can decide it, and the rest waits for the morning", () => undone(async (tx) => {
    await nobodyElse(tx);
    const deal = await reported(tx);
    const alex = await admin(tx);
    for (const id of [deal.buyerId, deal.sellerId]) await tx.user.update({ data: { roles: { push: "ADMIN" } }, where: { id } });
    await tellOfReport(tx, deal.reportId);
    const urgent = async () => (await tx.notification.findMany({ select: { body: true, href: true, userId: true }, where: { type: "ADMIN_REPORT" } })).filter(({ href }) => href.endsWith(deal.reportId));
    const news = await urgent();
    expect(news.map(({ userId }) => userId).sort()).toEqual([alex, deal.avery].sort());
    expect(news[0]).toMatchObject({ body: "Fraud or a scam", href: `/admin/reports/${deal.reportId}` });
    expect(await tx.emailOutbox.count({ where: { kind: "ADMIN_REPORT", userId: { in: [alex, deal.avery] } } })).toBe(2);
    const spam = await reportedPage(tx, deal);
    await tellOfReport(tx, spam);
    expect(await tx.notification.count({ where: { eventKey: `ADMIN_REPORT:${spam}` } })).toBe(0);
  }));
});

describe("a report about a buyer's page", () => {
  const TEXT = "Call me at 310-555-0142.";
  const HIDDEN = "Your text has contact details in it. Take them out.";
  async function reported(tx: Tx) {
    const [avery, nora, { profileId, userId }] = [await admin(tx), await seller(tx), await buyer(tx, "Maya Rivera", { bio: TEXT })];
    const reportId = await reportedPage(tx, { profileId, sellerId: nora });
    const profile = () => tx.buyerProfile.findUniqueOrThrow({ where: { id: profileId } });
    const hide = async (adminId = avery) => actOnReport(adminId, { reason: "CONTACT_DETAILS", reportId, seen: await state(tx, reportId), steps: ["HIDE_PROFILE"] });
    /** From the person's own page. */
    const hideThere = async (adminId: string) => hideProfile(adminId, { buyerProfileId: profileId, reason: "ABOUT_PEOPLE", seen: (await personPage(userId, adminId))!.buyer!.seen });
    return { avery, hide, hideThere, nora, profile, profileId, reportId, userId };
  }

  it("hides the profile together with the decision: the buyer reads why, and it comes back once it is changed", () => undone(async (tx) => {
    const { avery, hide, nora, profile, profileId, reportId, userId } = await reported(tx);
    expect(await hide()).toEqual({ name: "Maya Rivera", person: userId, what: "hid the profile" });
    const decided = await row(tx, reportId);
    expect(decided).toMatchObject({ resolution: `Hid the profile. ${HIDDEN}`, reviewedByUserId: avery, status: "ACTIONED" });
    expect(await profile()).toMatchObject({ hiddenAs: expect.arrayContaining([{ key: "bio", label: "Text", value: TEXT }]), hiddenAt: decided.reviewedAt, hiddenByUserId: avery, hiddenReason: HIDDEN });
    expect((await logged(tx, profileId)).map(({ action }) => action)).toEqual(["profile.hidden"]);
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.acted"]);

    const news = (await told(tx, userId)).at(-1)!;
    expect(news).toMatchObject({ body: expect.stringContaining(HIDDEN), type: "PROFILE_HIDDEN" });
    expect(JSON.stringify(news)).not.toMatch(/report|Nora|Avery/i);
    expect((await told(tx, nora)).map(({ type }) => type)).toEqual(["REPORT_RESOLVED"]);

    const waits = async () => (await waitingCases("profiles", avery)).some(({ id }) => id === profileId);
    expect(await waits()).toBe(false);
    await tx.buyerProfile.update({ data: { bio: "I look for a quiet street.", lastRefreshedAt: new Date(Date.now() + 1_000) }, where: { id: profileId } });
    expect(await waits()).toBe(true);
  }));

  it("suspends the person", () => undone(async (tx) => {
    const { avery, reportId, userId } = await reported(tx);
    expect(await actOnReport(avery, { reason: "FALSE_INFORMATION", reportId, seen: await state(tx, reportId), steps: ["SUSPEND"] })).toMatchObject({ what: "suspended the person" });
    expect(await tx.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ status: "SUSPENDED", suspendedReason: "Information that turned out to be wrong." });
    expect(await row(tx, reportId)).toMatchObject({ resolution: "Suspended the person. Information that turned out to be wrong.", status: "ACTIONED" });
    // The profile stays as it was, so dismissing the report after all has nothing to show.
    expect(await openReport(reportId, avery)).toMatchObject({ hidden: false, reported: { suspended: true }, showsAgain: null });
    expect(await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: await state(tx, reportId) })).toEqual({ name: "Maya Rivera", shown: null });
  }));

  it("shows the profile again when it is dismissed after all", () => undone(async (tx) => {
    const { avery, hide, profile, profileId, reportId, userId } = await reported(tx);
    await hide();
    const { seen, showsAgain } = await openReport(reportId, avery);
    expect(showsAgain).toBe("profile");
    for (let times = 0; times < 2; times += 1) expect(await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen })).toEqual({ name: "Maya Rivera", shown: "profile" });
    expect(await profile()).toMatchObject({ hiddenAs: null, hiddenAt: null, hiddenReason: null });
    expect(await row(tx, reportId)).toMatchObject({ resolution: "Nothing in it goes against our rules.", status: "DISMISSED" });
    expect((await logged(tx, profileId)).map(({ action }) => action)).toEqual(["profile.hidden", "profile.shown"]);
    expect((await told(tx, userId)).at(-1)).toMatchObject({ type: "PROFILE_RESTORED" });
    // Hidden once more, it is news once more.
    await hide();
    expect((await logged(tx, reportId)).map(({ action }) => action)).toEqual(["report.acted", "report.dismissed", "report.acted"]);
  }));

  it("has to be looked at again once the buyer has changed the page, whatever the decision", () => undone(async (tx) => {
    const { avery, profile, profileId, reportId, userId } = await reported(tx);
    const change = (bio: string, seconds: number) => tx.buyerProfile.update({ data: { bio, lastRefreshedAt: new Date(Date.now() + seconds * 1_000) }, where: { id: profileId } });
    const hide = (seen: string) => actOnReport(avery, { reason: "CONTACT_DETAILS", reportId, seen, steps: ["HIDE_PROFILE"] });
    const dismiss = (seen: string) => dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen });
    const isRefused = async (decide: () => Promise<unknown>) =>
      expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This changed after you opened it. Look at it again before you decide." });

    // Nobody hears that something has to go which is gone already.
    const visible = await state(tx, reportId);
    await change("I look for a quiet street.", 1);
    for (const decide of [hide, dismiss]) await isRefused(() => decide(visible));
    expect([(await profile()).hiddenAt, await told(tx, userId)]).toEqual([null, []]);
    await hide(await state(tx, reportId));

    // And sellers see nothing that no admin has read.
    const hidden = await state(tx, reportId);
    await change("No families with children, please.", 2);
    await isRefused(() => dismiss(hidden));
    expect((await profile()).hiddenAt).not.toBeNull();
    expect(await dismiss(await state(tx, reportId))).toMatchObject({ shown: "profile" });
  }));

  it("leaves a profile hidden that somebody has hidden for another reason, before or since", () => undone(async (tx) => {
    const { avery, hide, hideThere, nora, profile, profileId, reportId } = await reported(tx);
    await hide();
    await hideThere(avery);
    expect(await openReport(reportId, avery)).toMatchObject({ hidden: true, showsAgain: null });
    expect(await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: await state(tx, reportId) })).toMatchObject({ shown: null });
    expect(await profile()).toMatchObject({ hiddenAt: expect.any(Date), hiddenReason: "Keep your text about the home you want, not about people." });

    await showProfile(avery, { buyerProfileId: profileId, seen: (await personPage((await profile()).userId, avery))!.buyer!.seen });
    const second = await reportedPage(tx, { profileId, sellerId: nora });
    await hideThere(avery);
    expect(await openReport(second, avery)).toMatchObject({ hidden: true, showsAgain: null, status: "OPEN" });
    expect(await dismissReport(avery, { reason: "DEALT_WITH", reportId: second, seen: await state(tx, second) })).toMatchObject({ shown: null });
    expect((await profile()).hiddenAt).not.toBeNull();
  }));

  it("leaves the profile of somebody suspended as it is", () => undone(async (tx) => {
    const { avery, hide, profile, reportId, userId } = await reported(tx);
    await hide();
    await suspendPerson(avery, { reason: "MESSAGES", userId });
    expect((await openReport(reportId, avery)).showsAgain).toBeNull();
    expect(await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: await state(tx, reportId) })).toMatchObject({ shown: null });
    expect((await profile()).hiddenAt).not.toBeNull();
  }));

  it("is decided once, also when somebody hides the profile from the person's own page meanwhile", () => undone(async (tx) => {
    const { avery, hide, hideThere, nora, profileId, reportId } = await reported(tx);
    const [alex, seen] = [await admin(tx, "Alex Kim"), await state(tx, reportId)];
    const act = (adminId: string, id = reportId) => actOnReport(adminId, { reason: "CONTACT_DETAILS", reportId: id, seen, steps: ["HIDE_PROFILE"] });
    await hide();
    // The browser of Avery asks a second time.
    expect(await act(avery)).toMatchObject({ what: "hid the profile" });
    expect((await logged(tx, profileId)).map(({ action }) => action)).toEqual(["profile.hidden"]);
    expect(await refusal(tx, () => act(alex))).toMatchObject({ code: "CONFLICT", message: "Avery already decided this report." });

    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: await state(tx, reportId) });
    const second = await reportedPage(tx, { profileId, sellerId: nora });
    await hideThere(avery);
    for (const decision of [() => act(alex, second), () => dismissReport(alex, { reason: "WITHIN_RULES", reportId: second, seen })]) {
      expect(await refusal(tx, decision)).toMatchObject({ code: "CONFLICT", message: "Avery already hid this profile." });
    }
    expect(await row(tx, second)).toMatchObject({ status: "OPEN" });
  }));

  it("is for somebody else when the page is the admin's own, or the report", () => undone(async (tx) => {
    const { avery, nora, reportId, userId } = await reported(tx);
    for (const id of [nora, userId]) await tx.user.update({ data: { roles: { push: "ADMIN" } }, where: { id } });
    const seen = await state(tx, reportId);
    const decisions = (id: string) => [
      () => dismissReport(id, { reason: "WITHIN_RULES", reportId, seen }), () => actOnReport(id, { reason: "NOT_REAL", reportId, seen, steps: ["HIDE_PROFILE"] }),
    ];
    expect(await reportCase(reportId, userId)).toBeNull();
    expect((await openReport(reportId, nora)).mine).toBe(true);
    for (const decision of decisions(userId)) expect(await refusal(tx, decision)).toMatchObject({ message: "This report is about you. Another admin decides it." });
    for (const decision of decisions(nora)) expect(await refusal(tx, decision)).toMatchObject({ message: "This is your own. Another admin decides it." });
    expect((await openReport(reportId, avery)).status).toBe("OPEN");
  }));

  it("knows its own steps only, and a message its own", () => undone(async (tx) => {
    const { avery, profile, reportId } = await reported(tx);
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    const message = await reportedMessage(tx, deal);
    for (const [id, step] of [[reportId, "HIDE"], [reportId, "END"], [message.reportId, "HIDE_PROFILE"]] as const) {
      expect(await refusal(tx, async () => actOnReport(avery, { reason: "OTHER", reportId: id, seen: await state(tx, id), steps: [step] }))).toMatchObject({ code: "INVALID" });
      expect(await row(tx, id)).toMatchObject({ status: "OPEN" });
    }
    expect((await profile()).hiddenAt).toBeNull();
  }));
});

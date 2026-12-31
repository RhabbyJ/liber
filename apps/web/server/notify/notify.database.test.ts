import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "../../app/api/notifications/route";
import { endTime } from "../../lib/format";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { as, person, undone, waitingDeal, write } from "../test/database";
import type { NoticeData } from "./catalogue";
import { notify } from "./notify";

const mails = (tx: Tx, userId: string) => tx.emailOutbox.findMany({ orderBy: { kind: "asc" }, where: { userId } });
const live = async (userId: string, chat = "") => (await as(userId, () => GET(new NextRequest(`http://localhost/api/notifications${chat && `?chat=${chat}`}`)))).json();
const invite = (deal: Awaited<ReturnType<typeof waitingDeal>>): NoticeData<"INVITE_RECEIVED"> =>
  ({ buyer: "Maya R.", conversationId: deal.conversationId, home: "1 Test Grove Ave", inviteId: deal.inviteId, replyBy: endTime("2026-12-26T19:00:00Z"), seller: "Nora E." });

describe("telling somebody something", () => {
  it("is one line in the bell and one mail, however often it is said", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await notify(tx, "INVITE_RECEIVED", deal.buyerId, invite(deal));
    await notify(tx, "INVITE_RECEIVED", deal.buyerId, invite(deal));
    // A day and a time of day are never torn apart at the end of a line.
    expect(await live(deal.buyerId)).toMatchObject({
      adminWork: 0,
      recent: [{
        actionLabel: "View invite", body: "Reply by Sat,\u00a0Dec\u00a026, 11:00\u00a0AM\u00a0PT", href: `/buyer/invites/${deal.inviteId}`, read: false, title: "Nora E. invited you to see 1 Test Grove Ave",
        type: "INVITE_RECEIVED",
      }],
      unreadNotifications: 1,
    });
    const [mail, ...more] = await mails(tx, deal.buyerId);
    expect(more).toEqual([]);
    // What it says is fixed now. It may be read by others, so it holds no names, homes or addresses.
    const words = { subject: "A seller invited you to see their home", text: `Reply by ${endTime("2026-12-26T19:00:00Z")}.` };
    expect(mail).toMatchObject({ data: words, kind: "INVITE_RECEIVED", status: "PENDING", subjectId: deal.inviteId });
    expect(mail.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 60_000);
    expect(JSON.stringify(mail)).not.toMatch(/Nora|Maya|Grove|@/);
  }));

  it("is read by opening the page it leads to, and only by its owner", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await notify(tx, "INVITE_RECEIVED", deal.buyerId, invite(deal));
    const patch = (userId: string, body: unknown) => as(userId, () => PATCH(new NextRequest("http://localhost/api/notifications", {
      body: JSON.stringify(body), headers: { "content-type": "application/json", origin: "http://localhost" }, method: "PATCH",
    })));
    await patch(deal.sellerId, { hrefs: [`/buyer/invites/${deal.inviteId}`] });
    expect((await live(deal.buyerId)).unreadNotifications).toBe(1);
    await patch(deal.buyerId, { hrefs: [`/buyer/invites/${deal.inviteId}`] });
    expect((await live(deal.buyerId)).unreadNotifications).toBe(0);
  }));

  it("counts conversations with something from the other person, unless they are muted or open right now", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    expect((await live(deal.buyerId)).unreadConversations).toBe(0); // an invite is counted with the invites
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    await tx.conversationParticipant.updateMany({ data: { lastReadSeq: 2 }, where: { conversationId: deal.conversationId } });
    await write(tx, deal.conversationId, deal.buyerId);
    expect((await live(deal.buyerId)).unreadConversations).toBe(0);
    expect((await live(deal.sellerId)).unreadConversations).toBe(1);
    expect((await live(deal.sellerId, deal.conversationId)).unreadConversations).toBe(0);
    expect((await live(deal.sellerId, deal.buyerId)).unreadConversations).toBe(1);
    await tx.conversationParticipant.updateMany({ data: { mutedAt: new Date() }, where: { conversationId: deal.conversationId, userId: deal.sellerId } });
    expect((await live(deal.sellerId)).unreadConversations).toBe(0);
  }));

  it("counts the invites a buyer can still answer, for the buyer alone", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const waiting = async () => [(await live(deal.buyerId)).waitingInvites, (await live(deal.sellerId)).waitingInvites];
    expect(await waiting()).toEqual([1, 0]);
    // Read is not answered. While it is on hold, there is no answer to give.
    await tx.conversationParticipant.updateMany({ data: { lastReadSeq: 1 }, where: { conversationId: deal.conversationId } });
    expect(await waiting()).toEqual([1, 0]);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: deal.sellerId } });
    expect(await waiting()).toEqual([0, 0]);
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: deal.sellerId } });
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    expect(await waiting()).toEqual([0, 0]);
  }));

  it("shows admins, and nobody else, how much is waiting", () => undone(async (tx) => {
    const admin = await person(tx, ["ADMIN"]);
    const { adminWork } = await live(admin);
    const pending = await person(tx, ["SELLER"]);
    await tx.sellerAccess.upsert({ create: { reviewedAt: new Date(), status: "PENDING", userId: pending }, update: { reviewedAt: new Date(), status: "PENDING" }, where: { userId: pending } });
    expect((await live(admin)).adminWork).toBe(adminWork + 1);
    expect((await live(pending)).adminWork).toBe(0);
  }));
});

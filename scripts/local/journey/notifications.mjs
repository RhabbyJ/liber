import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { mailWords, NOTICES } from "../../../apps/web/server/notify/catalogue.ts";
import { addTour, atPacific, endInvite } from "../people.mjs";

export const title = "Notifications";

/** Who gets which kind. What is not named here can reach either side of a chat. The letter of this walk is not sent yet, so only its buyer may see it. */
const FOR_ADMINS = /^ADMIN_/;
const FOR_BUYERS = /^(BADGE|DOCUMENT|LOI|PRICE|PROFILE)_|^INVITE_(MISSED|RECEIVED|REMINDER|WITHDRAWN)$/;
const FOR_SELLERS = /^(HOME_(NEEDS_PAPER|REJECTED|UNVERIFIED|VERIFIED)|SAVED_CHANGED|SEARCH_ALERT|STILL_INTERESTED)$|^SELLER_|^INVITE_(ACCEPTED|DECLINED|EXPIRED)$/;
/** Only a site with Stripe tells anybody these, and has the pages. The walk `identity` opens them there. */
const NOT_HERE = /^(ID|PLAN)_/;
/** What the messages page says about a chat that is not there. The page as such answers all the same. */
const GONE = /This chat isn(&#x27;|')t available/;

/** What LiberDoor tells people: in the bell, on the page and by email, where it leads, how to stop it, and whether it runs. */
export default async function walk({ assert, cast, clock, db, fine, open, request, step }) {
  // Two homes of the walk share one sample photo, and the development server only looks at the second.
  fine(/Largest Contentful Paint/);
  const [buyer, other, seller, admin] = await Promise.all([
    cast.buyer(), cast.buyer("Olive Other"), cast.seller("Sasha Seller", [{}, {}, {}, {}, {}]), cast.admin(),
  ]);
  const [talking, declined, expired, withdrawn, closed] = await Promise.all([true, false, false, false, true].map((answered, home) => cast.invite(seller, buyer, { answered, home })));

  const notices = async (who) => (await db.query(`SELECT id, type, "readAt" FROM public."Notification" WHERE "userId" = $1 ORDER BY "createdAt" DESC`, [who.id])).rows;
  /** As notify() does it: a line in somebody's bell, and its email for so many minutes from now. */
  const tell = async (who, kind, { hoursAgo = 0, mailIn = null, ...facts } = {}) => {
    const data = { badge: "Verified funds", badgeId: randomUUID(), decision: randomUUID(), documentId: "walk", href: "/buyer/badges#funds", label: "proof of funds", name: who.name, reason: "The first page is missing.", ...facts };
    const { body, href, subject, title: titleOf } = NOTICES[kind];
    const [address, key] = [href(data), `${kind}:${subject(data)}`];
    await db.query(
      `INSERT INTO public."Notification" (id, "userId", type, title, body, href, "eventKey", "createdAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, timezone('utc', now()) - make_interval(hours => $7))`,
      [who.id, kind, titleOf(data), body?.(data) ?? "", address, key, hoursAgo],
    );
    if (mailIn === null) return;
    const due = new Date(Date.now() + mailIn * 60_000).toISOString();
    await db.query(
      `INSERT INTO public."EmailOutbox" (id, kind, "userId", "subjectId", data, "nextAttemptAt", "idempotencyKey", "createdAt", "updatedAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, timezone('utc', $5::timestamptz), $6, timezone('utc', now()), timezone('utc', now()))`,
      [kind, who.id, subject(data), { due, eventKey: key, href: address, ...mailWords(kind, data) }, due, `${who.id}:${key}`],
    );
  };
  const emails = async (who) => Object.fromEntries((await db.query(
    `SELECT kind, concat_ws(' ', status, "lastError") AS says FROM public."EmailOutbox" WHERE "userId" = $1`, [who.id],
  )).rows.map(({ kind, says }) => [kind, says]));

  const desk = await open(seller, "/notifications");
  const phone = await open(seller, "/seller/properties", { width: 375 });
  await step("an answer shows up by itself, on the open page and in the bell", async () => {
    await desk.see("Nothing yet");
    const reader = await open(buyer, `/buyer/invites/${declined.inviteId}`, { width: 375 });
    await reader.click("Decline");
    await reader.see("Decline this invite?");
    await sleep(400); // the sheet slides in
    await reader.click("Decline");
    await Promise.all([desk, phone].map((window) => window.hear("Bobbie B. declined your invite")));
    await phone.click("Notifications, 1 unread");
    await phone.see("See all");
  });

  await step("opening it leads there, and every window knows", async () => {
    await desk.click("Bobbie B. declined your invite");
    await desk.at(`/messages/${declined.conversationId}`);
    await phone.gone("Mark all read");
    assert((await notices(seller))[0].readAt, "It is still unread.");
  });

  await step("an email goes out for what nobody has seen, and only for that", async () => {
    await tell(buyer, "BADGE_ENDED", { mailIn: 0 });
    await db.query(`UPDATE public."Notification" SET "readAt" = timezone('utc', now()) WHERE "userId" = $1`, [buyer.id]);
    await Promise.all([tell(buyer, "DOCUMENT_REJECTED", { mailIn: 0 }), tell(buyer, "NAME_CHANGED", { mailIn: 0 }), tell(buyer, "BADGE_EXPIRING", { mailIn: 60, until: "Jan 7, 2027" })]);
    await clock("Send emails");
    const { text } = await request(admin, "/admin/health");
    const now = await emails(buyer);
    // The production build has no sender here. It says so, and loses nothing.
    if (text.includes("No email is sent.")) return assert.deepEqual([now.DOCUMENT_REJECTED, now.BADGE_EXPIRING], ["PENDING", "PENDING"]);
    assert.deepEqual(now, { BADGE_ENDED: "CANCELLED They saw it on LiberDoor first.", BADGE_EXPIRING: "PENDING", DOCUMENT_REJECTED: "SENT", NAME_CHANGED: "SENT" });
    assert.equal((await emails(seller)).INVITE_DECLINED, "PENDING", "An email about an answer waits two minutes, in case it is read on LiberDoor.");
  });

  await step("30 at a time, then older ones, Back to the one somebody opened, and all of them read at once", async () => {
    // Opening a page reads everything that leads there, so all but one lead somewhere else.
    for (let number = 1; number <= 34; number += 1) await (number === 33 ? tell(other, "BADGE_GRANTED", { hoursAgo: number }) : tell(other, "NAME_CHANGED", { hoursAgo: number, name: `Olive ${number}` }));
    const page = await open(other, "/notifications");
    const count = (selector) => page.evaluate(`document.querySelectorAll("main ${selector}").length`);
    assert.equal(await count("a.notice"), 30);
    await page.click("Show older");
    await page.gone("Show older");
    assert.equal(await count("a.notice"), 34);
    // Where the press will find it. After the press a build is on the next page at once.
    const place = await page.evaluate("(document.querySelector(\"a.notice[href^='/buyer/badges']\").scrollIntoView({ block: 'center', inline: 'nearest' }), scrollY)");
    await page.click("Verified funds: your badge is on your profile");
    await page.at("/buyer/badges");
    await page.settle();
    // As a page does that somebody else can change. The browser then has to ask for the list again.
    await page.evaluate("next.router.refresh()");
    await sleep(600);
    await page.evaluate("history.back()");
    await page.see("Verified funds: your badge is on your profile");
    const back = () => page.evaluate("scrollY");
    for (let tries = 0; Math.abs(await back() - place) > 2 && tries < 25; tries += 1) await sleep(80);
    assert.deepEqual([await count("a.notice"), Math.round(await back())], [34, Math.round(place)]);
    await page.evaluate("scrollTo(0, 0)");
    await page.click("Mark all read");
    await page.gone("Mark all read");
    assert.equal(await count("a.notice[data-unread]"), 0);
    await page.click("Unread");
    await page.see("You're all caught up");
  });

  const kinds = Object.entries(NOTICES).filter(([kind]) => !NOT_HERE.test(kind));
  await step(`${kinds.length} kinds lead to a page their reader may open, also when the thing has ended`, async () => {
    await endInvite(db, expired.conversationId, "EXPIRED", null);
    await endInvite(db, withdrawn.conversationId, "WITHDRAWN", seller.id);
    await addTour(db, closed.conversationId, { by: seller.id, slots: [atPacific(3, 11)] });
    await endInvite(db, closed.conversationId, "HOME_ARCHIVED", seller.id);
    await db.query(`UPDATE public."SellerProperty" SET "archivedAt" = timezone('utc', now()) WHERE id = $1`, [seller.homeIds[4]]);
    // The walk about letters goes on from there.
    const { rows: [letter] } = await db.query(
      `INSERT INTO public."LoiNegotiation" ("inviteId", "conversationId", "buyerUserId", "sellerUserId", "propertyId", "propertyIdentityVersion", "propertySnapshot", "updatedAt")
       SELECT id, $2, $3, "sellerId", "propertyId", "propertyIdentityVersion", app_private.home_snapshot("propertyId"), timezone('utc', now()) FROM public."Invite" WHERE id = $1 RETURNING id`,
      [talking.inviteId, talking.conversationId, buyer.id],
    );
    const { rows: [report] } = await db.query(
      `INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "buyerProfileId", category, "evidenceContext") VALUES ($1, $2, $3, 'FRAUD_OR_SCAM', '[]') RETURNING id`,
      [seller.id, buyer.id, buyer.profileId],
    );
    const visits = new Map();
    for (const deal of [talking, declined, expired, withdrawn, closed]) {
      const facts = {
        ...deal, buyerProfileId: buyer.profileId, exchangeId: letter.id, href: "/buyer/badges#funds", propertyId: seller.homeIds[deal === closed ? 4 : 0], query: "area=pasadena", reportId: report.id, talking: deal === talking,
      };
      for (const [kind, { href }] of kinds) {
        const readers = FOR_ADMINS.test(kind) ? [admin] : FOR_BUYERS.test(kind) ? [buyer] : FOR_SELLERS.test(kind) ? [seller] : [buyer, seller];
        for (const reader of readers) {
          const address = href(facts);
          // Of the chats that nobody ever answered in, one stands for all.
          if (address.startsWith("/messages/") && (deal === declined || deal === withdrawn)) continue;
          visits.set(`${reader.id} ${address}`, { address, kind, reader });
        }
      }
    }
    const wrong = [];
    const go = async ({ address, kind, reader }) => {
      try {
        const { text } = await request(reader, address);
        assert(!GONE.test(text), `${address} says that it isn't there.`);
      } catch (error) {
        wrong.push(`${kind} for ${reader.name}: ${error.message}`);
      }
    };
    // The first page of each sort by itself: the development server mixes up pages that it builds at the same time. The others together.
    const built = new Set();
    const others = [];
    for (const one of visits.values()) {
      const sort = one.address.split("?")[0].replace(/\/[^/]*\d[^/]*/g, "/*");
      if (built.has(sort)) others.push(one);
      else await go(one);
      built.add(sort);
    }
    await Promise.all(others.map(go));
    assert(!wrong.length, wrong.join("\n"));
  });

  await step("one press in an email stops that kind without a login, and a second one brings it back", async () => {
    const preview = await request(buyer, "/api/notifications/preview?mail=INVITE_RECEIVED&as=text", { expect: [200, 404] });
    if (!preview.headers.get("content-type").startsWith("text/plain")) return; // only the development server shows an email
    const { pathname, search } = new URL(preview.text.match(/Unsubscribe: (\S+)/)[1]);
    const wanted = async () => (await db.query(`SELECT "emailInvites" AS yes FROM public."NotificationPreference" WHERE "userId" = $1`, [buyer.id])).rows[0]?.yes ?? true;
    const guest = await open(null, pathname + search, { width: 375 });
    assert.equal(await wanted(), true, "Only looking at the page has changed something.");
    await guest.click("Unsubscribe");
    await guest.see("You're unsubscribed");
    assert.equal(await wanted(), false);
    await guest.click("Subscribe again");
    await guest.see("You get emails about invites");
    assert.equal(await wanted(), true);
    // What a mail program sends by itself: no cookies and no origin.
    const form = new FormData();
    form.set("List-Unsubscribe", "One-Click");
    const press = (link, expect) => request(null, `/api/unsubscribe${link}`, { expect, form, origin: null });
    await press(search, 200);
    assert.equal(await wanted(), false);
    const answers = await Promise.all([`${search.slice(0, -12)}AAAAAAAAAAAA`, "?t=forged", ""].map((link) => press(link, 404)));
    assert.equal(new Set(answers.map(({ text }) => text)).size, 1, "A damaged link is told apart from a forged one.");
  });

  await step("nobody reads or marks what belongs to somebody else, and nobody plays the clock", async () => {
    await tell(seller, "SELLER_APPROVED");
    const [mine] = await notices(seller);
    const answers = await Promise.all([mine.id, randomUUID()].map((notificationId) => request(other, "/api/notifications", { body: { notificationId }, method: "PATCH" })));
    assert.equal(answers[0].text, answers[1].text, "Somebody else's notification is told apart from none at all.");
    assert.equal((await notices(seller))[0].readAt, null);
    const { json } = await request(other, "/api/notifications/feed?show=all");
    const own = new Set((await notices(other)).map(({ id }) => id));
    assert(json.items.length && json.items.every(({ id }) => own.has(id)));
    for (const who of [null, admin]) await request(who, "/api/maintenance/run", { expect: 401 });
    for (const who of [buyer, seller]) await request(who, "/admin/health", { expect: [307, 404] });
  });

  await step("an admin sees what runs and what failed, and sends a lost email again", async () => {
    await tell(other, "DOCUMENT_REJECTED", { mailIn: 0 });
    await db.query(`UPDATE public."EmailOutbox" SET attempts = 11, "lastError" = 'Given up after two days. Resend did not answer.', status = 'FAILED' WHERE "userId" = $1`, [other.id]);
    const page = await open(admin, "/admin/health", { width: 375 });
    await page.see("Given up after two days. Resend did not answer.");
    for (const name of ["Emails", "Payments", "Deadlines and reminders", "Photos and papers"]) await page.see(name);
    // A job that failed has them open already.
    if (!(await page.evaluate("document.querySelector('main details').open"))) await page.click("Details");
    for (const name of ["Expire invites", "Send emails", "Clear old records"]) await page.see(name);
    if ((await page.text()).includes("No email is sent.")) return; // nothing to try again with
    await page.click(`Try again: ${mailWords("DOCUMENT_REJECTED").subject}`);
    await page.see("1 email is on its way again.");
    await clock("Send emails");
    assert.deepEqual(await emails(other), { DOCUMENT_REJECTED: "SENT" });
  });
}

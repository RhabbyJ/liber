import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { addMessage, adminClient, PASSWORD, samplePdf } from "../people.mjs";
import { up } from "../stack.mjs";

export const title = "Admin";

/** Every kind of case from waiting to decided, two admins at the same moment, and nothing of it for anybody else. */
export default async function walk({ assert, cast, clock, db, fine, id, open, request, step }) {
  // Advice of the development server about the first photo in view, and what an open window hears once its person is suspended.
  fine(/Largest Contentful Paint/, /401 \(Unauthorized\)/);
  // More than one admin, so that the parts can run side by side: a message after a redirect shows in whichever window of the same person moves next.
  const [avery, robin, casey, alex, drew, quinn, toni, faye, finn, fay, fred, shane, bea, sela, keys] = await Promise.all([
    ...["Avery Stone", "Robin Reed", "Casey Moore", "Alex Kim", "Drew Lane", "Quinn Ashe", "Toni Test"].map((name) => cast.admin(name)),
    cast.seller("Faye Finch", [{}, {}, {}]), cast.buyer("Finn Ford", { badges: [] }),
    cast.buyer("Fay Foster", { badges: ["PRE_APPROVED"] }), cast.newcomer("SELLER", { access: "PENDING", name: "Fred Fields" }),
    cast.newcomer("BUYER", { name: "Shane Shutt" }), cast.buyer("Bea Banks", { badges: [], bio: "Call me at 310 555 0142." }),
    cast.newcomer("SELLER", { access: "APPROVED", name: "Sela Stone" }), up(),
  ]);
  const [first, second] = faye.homeIds;
  const street = (number) => `${number}00 Faye ${id} Street`;
  const one = async (text, ...values) => (await db.query(text, values)).rows[0];
  const homeState = async (home) => (await one(`SELECT "ownershipVerificationStatus" AS state FROM public."SellerProperty" WHERE id = $1`, home)).state;
  const dealOf = (field, value) => one(`SELECT phase, end_reason AS why FROM app_private.deals WHERE ${field} = $1`, value);
  const told = async (who) => (await db.query(`SELECT title FROM public."Notification" WHERE "userId" = $1 ORDER BY "createdAt"`, [who.id])).rows.map((notice) => notice.title);

  /** A paper as its owner sends it. */
  const storage = adminClient(keys).storage.from("verification-documents");
  const send = async (who, { evidence = null, home = null, profile = null, sentAt = null, type }, ...lines) => {
    const [paper, bytes, file] = [randomUUID(), samplePdf(lines), `${who.id}/${randomUUID()}.pdf`];
    const { error } = await storage.upload(file, bytes, { contentType: "application/pdf" });
    assert(!error, `A paper could not be stored: ${error?.message}`);
    await db.query(`INSERT INTO public."VerificationDocument" (id, "userId", "uploadedByUserId", "buyerProfileId", "propertyId", "documentType", "ownershipEvidenceKind",
        "propertyIdentityVersion", "fileSizeBytes", "mimeType", "storagePath", "originalFilename", "uploadedAt", "updatedAt")
      VALUES ($1, $2, $2, $3, $4, $5::public."DocumentType", $6::public."OwnershipEvidenceKind", $7, $8, 'application/pdf', $9, 'paper.pdf', coalesce($10::timestamp, timezone('utc', now())), now())`,
    [paper, who.id, profile, home, type, evidence, home && 1, bytes.length, file, sentAt]);
    return paper;
  };
  /** Answers a question: the button that opens it, the reason, and the button that does it. */
  const decide = async (page, label, reason, confirm) => {
    await page.click(label);
    // The button that confirms it often says the same, so a press that did nothing would only show much later.
    for (let tries = 0; !(await page.evaluate("Boolean(document.querySelector('[role=dialog], dialog[open]'))")); tries += 1) {
      assert(tries < 100, `"${label}" has asked nothing.`);
      await sleep(50);
    }
    if (reason) await page.click(reason);
    await page.click(confirm);
  };
  /** Nothing is approved before its papers were on the screen. A phone opens a PDF in a tab of its own, and one comes back from there. */
  const read = async (page) => {
    for (let tries = 0; tries < 200; tries += 1) {
      const papers = await page.evaluate(`[...document.querySelectorAll("[data-paper]")].map((paper) => paper.dataset.paper)`);
      if (papers.length && papers.every((state) => state === "shown")) return;
      if (papers.includes("away")) {
        await page.click("css=[data-paper=away] a.button");
        await page.send("Page.bringToFront");
      }
      await sleep(50);
    }
    throw new Error("The papers of this case did not come onto the screen.");
  };

  // Longer ago than anything else on the desk, so they are the first ones there: also than the homes of a walk that broke off.
  const { sentAt } = await one(`SELECT (least(min("authorityAttestedAt"), timezone('utc', now()) - interval '40 days') - interval '1 minute')::text AS "sentAt"
    FROM public."SellerProperty" WHERE "ownershipVerificationStatus" = 'PENDING'`);
  await Promise.all([first, second].flatMap((home, index) => [
    db.query(`UPDATE public."SellerProperty" SET "ownershipVerificationStatus" = 'PENDING', "authorityAttestedAt" = $2::timestamp WHERE id = $1`, [home, sentAt]),
    send(faye, { evidence: "GOVERNMENT_ID", home, sentAt, type: "OWNERSHIP" }, "Sample ID card", "Faye Finch"),
    send(faye, { evidence: "PROPERTY_ADDRESS_PROOF", home, sentAt, type: "OWNERSHIP" }, "Sample tax bill", street(index + 1), "Owner: Faye Finch"),
  ]));
  const letter = await send(finn, { profile: finn.profileId, type: "PRE_APPROVAL" }, "Sample pre-approval letter", "Finn Ford, up to $1,250,000");
  const [{ conversationId }, { inviteId }] = await Promise.all([cast.invite(faye, finn, { answered: true, home: 2 }), cast.invite(faye, fay, { home: 2 })]);
  await addMessage(db, conversationId, finn.id, "Could I come on Saturday?", 1);
  const asked = await addMessage(db, conversationId, faye.id, "Wire $5,000 to my account first.", 1);
  // The database keeps its own copy of what was said.
  const { id: report } = await one(`INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "conversationId", "messageId", category, details, "evidenceBodySnapshot", "evidenceContext")
    VALUES ($1, $2, $3, $4, 'OFF_PLATFORM_PAYMENT_REQUEST', 'Money before I have seen the home?', '', '[]') RETURNING id`, finn.id, faye.id, conversationId, asked);

  // Whenever something is decided, every open page of the desk is read again. So a few parts go side by side, and each one leaves its pages.
  const parts = [papers, profile, race, sellers, reports, suspension, homes, former, search, testers, strangers];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const windows = [];
      await part(async (...how) => {
        const page = await open(...how);
        windows.push(page);
        return page;
      });
      await Promise.all(windows.map((page) => page.send("Page.navigate", { url: "about:blank" })));
    }
  }));
  await step("the history says who did what, for one person and of one kind", async () => {
    const page = await open(robin, `/admin/history?person=${faye.id}`);
    for (const line of [`Avery Stone verified ${street(1)}`, `took back the approval of ${street(2)}`, "Robin Reed hid the message and ended the chat after the report about Faye Finch", "Casey Moore ended"]) await page.see(line);
    await page.select("Kind", "Homes");
    await page.gone("hid the message");
    await page.see(`Avery Stone verified ${street(1)}`);
  });

  async function strangers() {
    await step("nobody else gets a page, a document or a name", async () => {
      const pages = ["/admin", "/admin?show=homes", `/admin/homes/${first}`, `/admin/documents/${letter}`, `/admin/reports/${report}`, "/admin/people", `/admin/people/${finn.id}`, "/admin/history"];
      for (const who of [faye, null]) {
        await Promise.all(pages.map(async (page) => {
          const { text } = await request(who, page, { expect: [307, 404] });
          assert(!/Finn Ford|Wire \$5,000/.test(text) && !text.includes(finn.email), `${page} tells ${who?.name ?? "a guest"} something.`);
        }));
        await request(who, `/api/documents/${letter}`, { expect: who ? 404 : 401 });
      }
      for (const who of [finn, avery]) await request(who, `/api/documents/${letter}`);
      const opened = await db.query(`SELECT "actorUserId" AS who FROM public."AdminAuditLog" WHERE action = 'document.opened' AND "targetId" = $1 AND "actorUserId" = ANY($2)`,
        [letter, [finn.id, avery.id]]);
      assert.deepEqual(opened.rows, [{ who: avery.id }], "An admin who opens a document is written down, its owner is not.");
    });
  }

  async function homes(open) {
    const desk = await open(avery, `/admin/homes/${first}`);
    await step("what an admin's button sends does nothing when somebody else sends it", async () => {
      await read(desk);
      await desk.evaluate(`(() => {
        const real = window.fetch;
        window.fetch = (address, init = {}) => {
          const headers = Object.fromEntries(new Headers(init.headers));
          if (!headers["next-action"]) return real(address, init);
          window.caught = { address: String(address), fields: [...init.body], headers };
          return new Promise(() => {});
        };
      })()`);
      await desk.click("Approve");
      const caught = await desk.evaluate("(async () => { while (!window.caught) await new Promise((done) => setTimeout(done, 50)); return window.caught; })()");
      assert(caught.fields.some(([, value]) => value === first), "This is not the request that approves the home.");
      await Promise.all([faye, finn, null].map(async (who) => {
        const form = new FormData();
        // As their own request: one that says it is Avery's is refused for that alone.
        for (const [name, value] of caught.fields) form.append(name, who && value === avery.id ? who.id : value);
        const { text } = await request(who, caught.address, { form, headers: caught.headers });
        assert.match(text, who ? /"code":"NOT_FOUND"/ : /"code":"SIGNED_OUT"/, `${who?.name ?? "A guest"} was not refused.`);
      }));
      assert.equal(await homeState(first), "PENDING");
    });

    await step("a home from the desk: both papers beside each other, one press, and the next case is open", async () => {
      await desk.go("/admin?show=homes");
      await desk.click(street(1));
      await desk.at(`/admin/homes/${first}`);
      await desk.see("Photo ID");
      await desk.see("Tax bill or deed");
      await read(desk);
      await desk.click("Approve");
      await desk.at(new RegExp(`^/admin/homes/(?!${first}).+\\?show=homes$`));
      await desk.see(`Faye Finch's home ${street(1)} is verified`);
      assert.equal(await homeState(first), "APPROVED");
      await desk.click("Open"); // in the message, back to the one that was just decided
      await desk.at(`/admin/homes/${first}`);
      await desk.see("Verified by Avery");
      await desk.see("Show the documents"); // they were private before, and are again
    });
  }

  async function race(open) {
    await step("two admins press at the same moment: one decision, and the other one reads whose it was", async () => {
      const [desk, phone] = await Promise.all([open(drew, `/admin/homes/${second}`), open(alex, undefined, { width: 375 })]);
      // A phone shows a PDF in a tab of its own. The page knows that before its scripts are there, and nothing jumps when they come.
      const heights = () => phone.evaluate(`[...document.querySelectorAll("[data-paper]")].map((paper) => paper.offsetHeight).filter(Boolean)`).catch(() => []);
      let drawn = [];
      await phone.go(`/admin/homes/${second}`, { early: async () => {
        for (let tries = 0; tries < 50 && !drawn.length; tries += 1) { await sleep(100); drawn = await heights(); }
      } });
      assert(await phone.evaluate("document.documentElement.scrollWidth <= innerWidth && innerWidth === 375"), "The page is wider than the phone.");
      await Promise.all([desk, phone].map(read));
      if (drawn.length) assert.deepEqual(await heights(), drawn, "The page jumps when it is clear that this device can't show PDFs.");
      await Promise.all([desk.click("Approve"), phone.click("Approve")]);
      const by = async () => (await db.query(`SELECT "reviewerUserId" AS id FROM public."PropertyVerificationDecision" WHERE "propertyId" = $1`, [second])).rows;
      for (let tries = 0; tries < 300 && !(await by()).length; tries += 1) await sleep(100);
      const [winner] = await by();
      const [other, name] = winner.id === drew.id ? [phone, "Drew"] : [desk, "Alex"];
      await other.see(`${name} already approved this home.`);
      await other.see(`Verified by ${name}`);
      assert.equal((await by()).length, 1);

      await desk.go(`/admin/homes/${second}`);
      await desk.click("Take back"); // and while this question is open, Alex does it
      await phone.click("Take back");
      await phone.click("The tax bill or deed turned out not to be right. Send a new one.");
      await phone.see("Only the tax bill or deed has to be sent again.");
      await phone.evaluate(`document.querySelector("#decision textarea").focus(); scrollTo(0, 0);`);
      await phone.press("a", 3);
      assert.equal(await phone.evaluate("scrollY"), 0, "The page runs away from the papers while somebody writes about them.");
      await phone.fill("In your own words", "It is from 2019.");
      await phone.press("Escape"); // for a closer look at them, for example
      await phone.gone("Take the approval back");
      await decide(phone, "Take back", null, "Take back");
      await phone.see(`${street(2)} is no longer verified`);
      await desk.evaluate("window.next.router.refresh()");
      await desk.see("Approval taken back by Alex");
      await desk.gone("Take the approval back");
      const seller = await open(faye, "/notifications", { width: 375 });
      await seller.see(`${street(2)} is no longer verified`);
      await seller.see("The tax bill or deed turned out not to be right. Send a new one. It is from 2019.");
      assert.equal(await homeState(second), "REJECTED");
    });
  }

  async function papers(open) {
    const badge = async (who) => (await one(`SELECT status FROM public."BuyerBadge" WHERE "buyerProfileId" = $1 ORDER BY "createdAt" DESC`, who.profileId))?.status;
    await step("a letter and its badge are one decision, and the buyer reads why it ends", async () => {
      const [page, buyer] = await Promise.all([open(casey, `/admin/documents/${letter}`), open(finn, undefined, { width: 375 })]);
      await page.see("What Finn says");
      await read(page);
      await decide(page, "Approve", null, "Approve");
      await page.see("Enter the date it says, or check that it says none.");
      await page.click("No date on the letter");
      await page.see("The badge counts until");
      // What it is worth stands on the letter, not in what Finn looks for.
      assert.equal(await page.evaluate(`document.querySelector("#decision [name=covers]").value`), "", "The price is filled in before anybody has read the letter.");
      await page.click("Approve");
      await page.see("Enter the highest price this letter is enough for.");
      await page.fill("Covers homes up to", "500k");
      await page.see("Sellers won't see the badge until that is lower.");
      await page.click("Approve");
      await page.see("Badge given to Finn Ford: Pre-approved, up to $500,000 until");
      await page.see("so sellers don't see it.");
      assert.equal(await badge(finn), "ACTIVE");
      await buyer.go("/buyer/badges");
      await buyer.see("Covers homes up to $500,000");
      await buyer.see("so sellers don't see this badge");
      await buyer.click("Change your budget");
      await buyer.click("Edit money");
      await buyer.fill("Up to", "500000");
      await buyer.click("Save");
      await buyer.see("Saved");
      // The lowest price was higher than that, and does not take its place.
      const { rows: [budget] } = await db.query(`SELECT "budgetMax"::int most, "budgetMin"::int least FROM public."BuyerProfile" WHERE id = $1`, [finn.profileId]);
      assert.deepEqual(budget, { least: null, most: 500_000 });
      await buyer.go("/buyer/badges");
      await buyer.see("Verified until");
      // The letter does say a day, and somebody only saw it now.
      const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
      const [year, month, day] = later.split("-");
      await page.click("Change badge");
      for (const digit of month + day + year) await page.press(digit);
      await page.click("Change");
      await page.see(`The badge counts for homes up to $500,000 until ${new Date(later).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC", year: "numeric" })}.`);
      await page.click("Change badge");
      assert.equal(await page.evaluate(`document.querySelector("#decision [type=date]").value`), later, "The question still has the day from before.");
      await page.press("Escape");
      await decide(page, "End badge", "The lender or bank couldn't confirm it.", "End badge");
      await page.see("Finn Ford's badge Pre-approved has ended");
      assert.equal(await badge(finn), "REVOKED");
      await buyer.go("/notifications");
      await buyer.see("The lender or bank couldn't confirm it.");
    });

    await step("a proof of funds: a price and no date, and sellers see the badge", async () => {
      const funds = await send(finn, { profile: finn.profileId, type: "VERIFIED_FUNDS" }, "Sample bank statement", "Finn Ford, $1,300,000");
      const page = await open(casey, `/admin/documents/${funds}`);
      await read(page);
      await page.click("Approve");
      await page.see("Covers homes up to");
      assert.equal(await page.evaluate(`document.querySelectorAll("#decision [type=date], #decision [type=checkbox]").length`), 0, "It asks for a date that no bank statement has.");
      await page.fill("Covers homes up to", "1,300,000");
      await page.click("css=#decision [role=dialog] button[type=submit]");
      await page.see("Badge given to Finn Ford: Verified funds, up to $1,300,000 until");
      const { text } = await request(sela, `/buyers/${finn.profileId}`);
      assert.match(text, /Verified funds/, "The seller does not see the badge.");
    });

    await step("a badge whose day has come ends by itself", async () => {
      await db.query(`UPDATE public."BuyerBadge" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE "buyerProfileId" = $1`, [fay.profileId]);
      await clock("End badges");
      assert.equal(await badge(fay), "EXPIRED");
      assert((await told(fay)).includes("Pre-approved: your badge has ended"));
    });
  }

  async function reports(open) {
    await step("a report: the message goes, the chat ends, and the second admin is told that it is decided", async () => {
      const [page, late] = await Promise.all([open(robin, "/admin?show=reports"), open(alex, `/admin/reports/${report}`)]);
      await late.click("Dismiss");
      await late.click("Nothing in it goes against our rules.");

      await page.click(`css=a[href^="/admin/reports/${report}"]`);
      await page.see("Wire $5,000 to my account first.");
      await page.click("Take action");
      for (const words of ["Hide the message", "End the chat", "Asking for money or a deal outside of LiberDoor.", "Take action"]) await page.click(words);
      await page.see("The report about Faye Finch is decided: you hid the message and ended the chat");
      await late.click("Dismiss");
      await late.see("Robin already decided this report.");

      assert.deepEqual(await dealOf("conversation_id", conversationId), { phase: "ENDED", why: "ADMIN" });
      const { text } = await request(finn, `/messages/${conversationId}`);
      assert.match(text, /Could I come on Saturday\?/, "The rest of the chat is gone too.");
      assert.doesNotMatch(text, /Wire \$5,000/, "The message is still there.");
      assert((await told(finn)).includes("Your report was reviewed"));
      const heard = await told(faye);
      assert(heard.includes("We removed a message you wrote"), "The writer was not told.");
      assert(!heard.some((notice) => /report/i.test(notice)), "The other person heard of the report.");
    });
  }

  async function profile(open) {
    await step("an urgent report is in an admin's bell at once, and leads to what LiberDoor knows about the person", async () => {
      const [page, theirs] = await Promise.all([open(alex, "/notifications"), open(sela, `/buyers/${fay.profileId}`)]);
      await theirs.click("css=main button[aria-label=More]");
      await theirs.click("Report");
      await theirs.click("Not a real buyer, or a scam");
      await theirs.click("css=dialog[open] button[type=submit]");
      await theirs.see("Reported. We'll look at it.");
      const { href } = await one(`SELECT href FROM public."Notification" WHERE "userId" = $1 AND type = 'ADMIN_REPORT' ORDER BY "createdAt" DESC LIMIT 1`, alex.id);
      await page.click(`css=main a[href="${href}"]`);
      for (const words of ["Not a real buyer, or a scam", "Pre-approved until", "1 invite received, 0 answered"]) await page.see(words);
      await decide(page, "Dismiss", "Nothing in it goes against our rules.", "Dismiss");
      await page.see("The report about Fay Foster is dismissed");
      const { body } = await one(`SELECT body FROM public."Notification" WHERE "userId" = $1 AND type = 'REPORT_RESOLVED' ORDER BY "createdAt" LIMIT 1`, sela.id);
      assert.match(body, /Never send money/);
    });

    await step("a reported page: hidden with a reason, corrected by its buyer, and visible again after a look at what is new", async () => {
      // What the seller's button writes down; the walk "buyers" presses it.
      const { id: about } = await one(`INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "buyerProfileId", category, "evidenceContext")
        VALUES ($1, $2, $3, 'SPAM', '[{ "key": "bio", "label": "Text", "value": "Call me at 310 555 0142." }]') RETURNING id`, sela.id, bea.id, bea.profileId);
      const [page, theirs] = await Promise.all([open(alex, `/admin/reports/${about}`), open(bea, undefined, { width: 375 })]);
      await page.see("Call me at 310 555 0142.");
      await decide(page, "Hide profile", "Your text has contact details in it. Take them out.", "Hide");
      await page.see("The report about Bea Banks is decided: you hid the profile");
      await request(sela, `/buyers/${bea.profileId}`, { expect: 404 });
      await theirs.go("/buyer/profile");
      await theirs.see("Your text has contact details in it. Take them out.");
      await theirs.click("Edit your plans");
      await sleep(400);
      await theirs.fill("Your plans", "A quiet street would be nice.");
      await theirs.click("Save");
      await theirs.see("Saved");
      await page.click("Bea's buyer page");
      await page.see("Bea changed the hidden profile");
      for (const words of ["Call me at 310 555 0142.", "A quiet street would be nice."]) await page.see(words);
      await page.click("Show again");
      await page.see("Bea Banks's profile is no longer hidden");
      await request(sela, `/buyers/${bea.profileId}`);
      assert(!(await told(bea)).some((notice) => /report/i.test(notice)), "The buyer heard of the report.");
      assert((await told(sela)).includes("Your report was reviewed"));
    });
  }

  async function search(open) {
    await step("somebody found by the address: one invite ends, both are told, and not why", async () => {
      const page = await open(casey, "/admin/people");
      await page.fill("Name, email, code or address", faye.email);
      await page.see("1 person");
      await page.click("Faye Finch");
      await decide(page, `End the invite for ${street(3)}`, "The invite was a mistake.", "End");
      await page.see(`The invite for ${street(3)} has ended`);
      assert.deepEqual(await dealOf("invite_id", inviteId), { phase: "ENDED", why: "ADMIN" });
      for (const who of [faye, fay]) assert((await told(who)).includes(`The chat about ${street(3)} has ended`), `${who.name} was not told.`);
      const { hits } = await one(`SELECT count(*)::integer AS hits FROM public."Notification" WHERE "userId" = ANY($1) AND body ILIKE '%mistake%'`, [faye.id, fay.id]);
      assert.equal(hits, 0, "The reason is only for admins.");
    });
  }

  async function suspension(open) {
    await step("a suspended person is out at once, reads why at the login, and gets in again once restored", async () => {
      const [page, theirs, door] = await Promise.all([
        open(drew, `/admin/people/${shane.id}`), open(shane), open({ cookies: [], email: `door-${id}` }, "/login", { width: 375 }),
      ]);
      const logIn = async () => {
        await door.fill("Email", shane.email);
        await door.fill("Password", PASSWORD);
        await door.press("Enter");
      };
      const banned = async () => (await one("SELECT coalesce(banned_until > now(), false) AS banned FROM auth.users WHERE id = $1", shane.id)).banned;
      await decide(page, "Suspend account", "Information that turned out to be wrong.", "Suspend");
      await page.see("Shane Shutt is suspended");
      assert(await banned(), "The sign-in service has not heard of it.");
      await theirs.go("/account");
      await theirs.at("/login?why=ended&next=%2Faccount");
      await logIn();
      await door.see("This account is suspended. Reason: Information that turned out to be wrong.");
      await page.see("Restoring lets Shane log in again. What has ended stays ended.");
      await page.click("Restore");
      await page.see("Shane Shutt's account is active again");
      assert(!await banned(), "The sign-in service still refuses this person.");
      await logIn();
      await door.at("/buyer/profile");
    });
  }

  async function sellers(open) {
    await step("a seller let in without a home, on hold by mistake, rejected and let in again reads each time how it stands", async () => {
      const [page, theirs] = await Promise.all([open(casey, `/admin/people/${fred.id}`), open(fred, "/seller/properties", { width: 375 })]);
      await theirs.see("Verify your home to see whole profiles and invite buyers.");
      // Nothing waits here, so there is no bar that asks for a decision.
      assert.equal(await page.evaluate(`[...document.querySelectorAll("main button")].filter((one) => /^(Approve|Reject)/.test(one.textContent)).length`), 0);
      await decide(page, "Give access without a verified home", null, "Give access");
      await page.see("Fred Fields is approved");
      await theirs.gone("Verify your home to see whole profiles and invite buyers.");
      await theirs.go("/account");
      await decide(page, "Put on hold", "It was approved by mistake. We're looking at it again.", "Put on hold");
      await theirs.see("Your seller account is on hold.");
      await theirs.see("It was approved by mistake. We're looking at it again.");
      await page.see("Taken back by Casey Moore");
      await decide(page, "Reject", "Add the home you want to sell first, then ask again.", "Reject");
      await page.see("Fred Fields was rejected");
      await theirs.hear("Add the home you want to sell first");
      await theirs.click("Ask again");
      await theirs.see("You can see whole profiles and invite buyers once we've checked your seller account.");
      await theirs.go("/");
      await theirs.see("You can see whole profiles and invite buyers once we've checked your seller account.");
      await page.go(`/admin/people/${fred.id}`);
      await page.see("Rejected before");
      await page.click("Approve");
      await page.see("Fred Fields is approved");
      await theirs.hear("Add your home to see who fits it.");
    });
  }

  async function former(open) {
    await step("an admin who is none any more gets nowhere", async () => {
      const [page, theirs] = await Promise.all([open(casey, "/admin/people"), open(quinn, "/admin")]);
      await page.go(`/admin/people/${quinn.id}`);
      await decide(page, "Remove admin role", null, "Remove");
      await page.see("Quinn Ashe is no longer an admin");
      await theirs.click("People");
      await theirs.at(/^\/(?!admin)/);
      await request(quinn, "/admin", { expect: [307, 404] });
    });
  }

  async function testers(open) {
    await step("whoever is an admin only from testing mode loses the role in one press", async () => {
      await db.query(`INSERT INTO public."AdminAuditLog" (id, "actorUserId", action, "targetType", "targetId")
        SELECT $1, id, 'testing_mode.access_granted', 'user', id::text FROM public."User" WHERE id = $2`, [randomUUID(), toni.id]);
      const page = await open(casey, "/admin", { width: 375 });
      await page.see("only because of testing mode.");
      await decide(page, "Remove their role", null, "Remove their role");
      await page.gone("only because of testing mode.");
      await request(toni, "/admin", { expect: [307, 404] });
      await page.see("waiting for a decision");
    });
  }
}

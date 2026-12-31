import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { PDFDocument } from "pdf-lib";
import { samplePdf } from "../people.mjs";

export const title = "Profile";

/**
 * A buyer fills in the first profile on a phone, keeps it right afterwards, and becomes verified. Now and then somebody
 * double-clicks, where the second half would fall on something else that has come there.
 */
export default async function walk({ assert, cast, clock, db, fine, open, request, step }) {
  // Sending a file after the session has ended.
  fine(/401 \(Unauthorized\) \S+\/api\/uploads$/);
  const [fresh, june, iris, otis, seller, admin] = await Promise.all([
    cast.newcomer("BUYER", { name: "Wren Newcomb" }), cast.buyer("June Alder"), cast.buyer("Iris Calder", { badges: [] }), cast.buyer("Otis Lane"),
    cast.seller("Theo Marsh"), cast.admin(),
  ]);
  const profileOf = async (who) => (await db.query(`
    SELECT profile.*, (SELECT array_agg(area.slug ORDER BY chosen.position) FROM public.buyer_desired_service_areas chosen
      JOIN public.service_areas area ON area.id = chosen.service_area_id WHERE chosen.buyer_profile_id = profile.id) AS places
    FROM public."BuyerProfile" profile WHERE profile."userId" = $1`, [who.id])).rows[0];
  const heading = (page) => page.evaluate("document.querySelector('h1').innerText.replace(/\\s+/g, ' ')");
  /** A slow line, or the usual one again. */
  const line = (page, latency = 0) => page.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency, offline: false, uploadThroughput: -1 });
  /** A dialog slides in; presses on the way miss it. */
  const edit = async (page, part) => { await page.click(`Edit ${part}`); await sleep(400); };

  await Promise.all([begin(), change(), prove(), stayAway()]);

  async function begin() {
    const phone = await open(fresh, undefined, { width: 375 });
    await step("the first profile: one question on a screen, and every answer is kept", async () => {
      const fits = async () => {
        const [height, wide] = await phone.evaluate("[document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]");
        assert(height <= 0 && wide <= 0, `"${await heading(phone)}" does not fit on a phone: ${height} px too high, ${wide} px too wide.`);
      };
      const press = async (button, question, { twice } = {}) => { await phone.click(button, { twice }); await phone.see(question); await fits(); };
      const next = (question) => press("css=button[type=submit]", question);
      await phone.go("/buyer/profile", { status: 200 });
      await phone.see("Sellers see you on the map in all of them.");
      await next("Choose at least one place.");
      // One place is still being looked up while the next one is chosen. Neither pushes the other out.
      await line(phone, 2_500);
      await phone.fill("Add a city, neighborhood or ZIP code", "burbank");
      await phone.press("Enter");
      await phone.press("Tab");
      await phone.click("Santa Monica");
      await phone.see("Burbank added");
      await line(phone);
      await phone.fill("Add a city, neighborhood or ZIP code", "pasad");
      await phone.see("South Pasadena");
      await phone.click("Pasadena", { twice: true });
      await phone.evaluate("[...document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Make main: Burbank').focus()");
      await phone.press("Enter");
      assert.equal(await phone.evaluate("document.activeElement.textContent"), "Main area", "Whoever has only a keyboard is lost, because the button is gone.");
      await phone.click("Make main: Pasadena", { twice: true });
      await next("What kind of home?");
      await phone.click("House");
      await phone.click("css=[data-field=bedroomsMin] label:nth-of-type(4)");
      await next("What's your budget?");
      await phone.see("It tells sellers whether their home fits.");
      await phone.see("first name and last initial");

      // Another device goes on at the same question, and Back stays among the questions.
      await phone.see("Saved");
      const desk = await open(fresh, "/buyer/profile");
      assert.equal(await heading(desk), "What's your budget?");
      await desk.click("Back");
      await desk.see("What kind of home?");

      // From here on it can be published. The rest makes it better.
      await press("Publish", "Enter your highest price.");
      await phone.fill("Up to", "95000");
      await phone.click("$950,000");
      assert.equal(await phone.evaluate("document.querySelector('[data-field=budgetMax] input').value"), "950,000");
      await phone.fill("Up to", "1.2m");
      // "Publish" stays where it is from here on, and beside it "Next" stands where "Add more" was.
      const publishAt = () => phone.evaluate("[...document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Publish').getBoundingClientRect().right");
      const edge = await publishAt();
      await press("Add more", "Any limits on size or year?", { twice: true });
      await phone.see("Optional");
      assert.equal(await publishAt(), edge, "\"Publish\" has moved.");
      await next("What matters to you?");
      await phone.click("Garage");
      await phone.click("Garage");
      await phone.click("Yard");
      await next("Tell sellers about your plans");
      await phone.fill("Your plans", "Call me at 310 555 0142, I can be flexible about the closing date.");
      await press("Publish", "This looks like a phone number.");
      await phone.see("Not saved yet");

      // Such an answer is not lost either when somebody leaves the page.
      await phone.size(1440);
      await phone.click("Messages");
      await phone.see("Your last answer isn't saved.");
      await phone.click("Go back");
      await phone.see("This looks like a phone number.");
      assert.match(await phone.evaluate("document.querySelector('textarea').value"), /^Call me/);
      await phone.size(375);

      // What was just written is what somebody wants to see of the page.
      await phone.fill("Your plans", "I can be flexible about the closing date.");
      await phone.click("See what sellers see");
      await phone.see("About Wren");
      await sleep(400);
      const shown = await phone.evaluate(`(() => { const box = [...document.querySelectorAll("dialog[open] p")].at(-1).getBoundingClientRect(); return box.top > 0 && box.bottom <= innerHeight; })()`);
      assert(shown, "The preview doesn't show the words that were just written.");
      await phone.press("Escape");
      await phone.gone("About Wren");
      await phone.click("Publish");
      await phone.see("Sellers can find you now");
      await phone.see("48 hours to reply");
      const profile = await profileOf(fresh);
      assert.deepEqual(
        [profile.status, profile.places, profile.homeTypes, profile.bedroomsMin, profile.mustHaves, profile.niceToHaves, Number(profile.budgetMax), profile.bio],
        ["ACTIVE", ["pasadena", "burbank", "santa-monica"], "{HOME}", 3, ["GARAGE"], ["YARD"], 1_200_000, "I can be flexible about the closing date."],
      );
    });

    await step("sellers see just what the preview promised, and the buyer hears that they looked", async () => {
      const { id } = await profileOf(fresh);
      const page = await open(seller, `/buyers/${id}`);
      await page.see("Wren N.");
      const text = await page.text();
      assert(!/Newcomb/.test(text) && !text.includes(fresh.email), "The page gives away the last name or the address.");
      // The seller's browser reports the visit by itself, a moment after the page is there.
      const visits = async () => (await db.query(`SELECT 1 FROM public."SellerBuyerMark" WHERE "buyerProfileId" = $1 AND "lastViewedAt" IS NOT NULL`, [id])).rowCount;
      for (let tries = 0; tries < 80 && !await visits(); tries += 1) await sleep(100);
      await phone.go("/buyer/profile");
      await phone.see("1 seller opened your profile this week");
    });
  }

  async function change() {
    const { conversationId } = await cast.invite(seller, june, { answered: true });
    const [here, there] = await Promise.all([open(june, "/buyer/profile"), open(june, "/buyer/profile", { width: 375 })]);
    await step("each part is changed by itself, so two windows don't undo each other", async () => {
      await edit(there, "your plans");
      await there.fill("Your plans", "A quiet street would be nice.");
      await edit(here, "money");
      await here.fill("Up to", "800000");
      await here.fill("From", "950,000"); // the wrong way round
      await here.press("Escape");
      await here.see("Discard your changes?");
      await here.click("Keep editing");
      await here.fill("Up to", "900k");
      await here.click("Save");
      await here.see("Saved");
      await there.click("Save");
      await there.see("Saved");
      await there.see("$800,000 to $900,000");
      const { bio, budgetMax, budgetMin } = await profileOf(june);
      assert.deepEqual([bio, Number(budgetMin), Number(budgetMax)], ["A quiet street would be nice.", 800_000, 900_000]);
    });

    await step("a pause hides the profile and ends nothing, also when somebody was faster than the scripts of the page", async () => {
      await here.go("/buyer/profile", { early: () => here.click("Sellers can find you", { early: true }) });
      await here.see("Your chats go on.");
      await here.see("Undo");
      assert.equal((await profileOf(june)).status, "PAUSED");
      assert.equal((await db.query("SELECT phase FROM app_private.deals WHERE conversation_id = $1", [conversationId])).rows[0].phase, "OPEN");
      await here.click("Undo");
      await here.see("Sellers can find you now");
      assert.equal((await profileOf(june)).status, "ACTIVE");
      // Off and on again before the first answer is there: the last press counts.
      await line(here, 900);
      for (let presses = 0; presses < 2; presses += 1) await here.click("Sellers can find you");
      for (const status of ["PAUSED", "ACTIVE"]) {
        for (let tries = 0; tries < 60 && (await profileOf(june)).status !== status; tries += 1) await sleep(100);
        assert.equal((await profileOf(june)).status, status);
      }
    });
  }

  async function prove() {
    const phone = await open(iris, "/buyer/badges", { width: 375 });
    const folder = mkdtempSync(path.join(tmpdir(), "liber-letter-"));
    try {
      const letter = path.join(folder, "letter.pdf");
      writeFileSync(letter, samplePdf(["Pre-approval letter", "Iris Calder, up to $900,000"]));
      const papers = async () => (await db.query(`SELECT id, "reviewStatus" AS state FROM public."VerificationDocument" WHERE "userId" = $1 ORDER BY "uploadedAt"`, [iris.id])).rows;

      const withdraw = async (question) => {
        await phone.click("Withdraw");
        await phone.see(question);
        await sleep(700); // The red button does not listen at once.
        await phone.click("Withdraw");
      };

      await step("photos of a letter become one PDF, only its owner and LiberDoor can open it, and it can be taken back", async () => {
        const broken = path.join(folder, "page 4.jpg");
        writeFileSync(broken, "This is no picture.");
        await phone.upload("Add your letter", ...["house-1", "house-2", "house-3"].map((name) => `apps/web/public/images/homes/${name}.webp`), broken);
        await phone.see("3 pages, uploaded as one PDF");
        await phone.see("page 4.jpg: This photo can't be opened here.");
        await phone.click("Remove page 1", { twice: true });
        await phone.see("2 pages, uploaded as one PDF");
        await phone.see("page 4.jpg: This photo can't be opened here."); // It is still missing.
        await phone.click("Upload");
        await phone.see("In review since", { seconds: 60 });
        const [{ id }] = await papers();
        const { bytes, headers } = await request(iris, `/api/documents/${id}`);
        assert.equal(headers.get("content-type"), "application/pdf");
        assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2, "Two photos did not become a PDF of two pages.");
        for (const who of [seller, fresh]) await request(who, `/api/documents/${id}`, { expect: 404 });
        await withdraw("Withdraw your pre-approval letter?");
        await phone.gone("In review since");
        assert.deepEqual((await papers()).map(({ state }) => state), ["WITHDRAWN"]);
      });

      await step("a letter waits until its owner has logged in again, a reviewer approves it, sellers see the badge, and withdrawing it ends that", async () => {
        await phone.send("Network.clearBrowserCookies");
        await phone.upload("Add your letter", letter);
        await phone.see("You're logged out");
        await sleep(600); // Reading the page again would lead to the login, without the letter.
        await phone.send("Network.setCookies", { cookies: iris.cookies.map(({ name, value }) => ({ domain: "localhost", httpOnly: true, name, path: "/", sameSite: "Lax", value })) });
        await phone.evaluate("window.dispatchEvent(new Event('focus'))");
        await phone.see("In review since", { seconds: 60 });
        const [, { id }] = await papers();
        const desk = await open(admin, `/admin/documents/${id}`);
        for (const press of ["Approve", "No date on the letter"]) await desk.click(press);
        await desk.fill("Covers homes up to", "5m");
        await desk.click("Approve");
        await desk.see("Badge given");
        await phone.hear("Verified until");
        assert.equal(await phone.evaluate("document.querySelector('h1').innerText"), "Verification");
        const page = await open(seller, `/buyers/${iris.profileId}`);
        // The similar buyers at the end of the page have badges of their own.
        const verified = async () => /Pre-approved/.test((await page.text()).split("Similar buyers")[0]);
        assert(await verified(), "The seller does not see the badge.");
        await withdraw("Your badge ends at once");
        await phone.gone("Verified until");
        await page.go(`/buyers/${iris.profileId}`);
        assert(!await verified(), "The badge outlived its letter.");
      });
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  }

  async function stayAway() {
    await step("a buyer who stays away is asked by mail, paused after the day it names, and back with one press", async () => {
      const pass = async (days) => {
        await db.query(`UPDATE public."User" SET "lastActiveAt" = coalesce("lastActiveAt", now()) - make_interval(days => $2) WHERE id = $1`, [otis.id, days]);
        await db.query(`UPDATE public."BuyerProfile" SET "lastRefreshedAt" = "lastRefreshedAt" - make_interval(days => $2) WHERE id = $1`, [otis.profileId, days]);
        await db.query(`UPDATE public."Notification" SET "createdAt" = "createdAt" - make_interval(days => $2) WHERE "userId" = $1`, [otis.id, days]);
        await clock("Pause buyers who are away");
        return profileOf(otis);
      };
      assert.equal((await pass(40)).status, "ACTIVE");
      const mails = async () => (await db.query(`SELECT data->>'text' AS text FROM public."EmailOutbox" WHERE "userId" = $1 ORDER BY "createdAt"`, [otis.id])).rows;
      const [asked] = await mails();
      if (!asked) {
        // The production build has no sender here. Then nobody is asked, and nobody is paused.
        assert((await request(admin, "/admin/health")).text.includes("No email is sent."), "Nobody asked Otis whether he still looks.");
        assert.equal((await pass(32)).status, "ACTIVE");
        return assert.deepEqual(await mails(), []);
      }
      assert.match(asked.text, /^You were last on LiberDoor on .+\. If you don't come back by .+, sellers can no longer find you\.$/);
      await clock("Send emails"); // Only whoever the mail has reached is paused.
      assert.equal((await pass(32)).status, "PAUSED");
      assert.equal((await mails()).length, 2);
      const page = await open(otis, "/buyer/profile");
      await page.see("Paused");
      await page.click("Sellers can find you");
      await page.see("Sellers can find you now");
      assert.equal((await profileOf(otis)).status, "ACTIVE");
    });
  }
}

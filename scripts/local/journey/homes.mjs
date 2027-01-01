import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { withoutLookups } from "../lookups.mjs";
import { samplePdf } from "../people.mjs";

export const title = "Homes";

const NOBODY = "00000000-0000-4000-8000-000000000001";
const PICTURE = (name) => `apps/web/public/images/homes/${name}.webp`;

/** A seller brings a home in, from its address to the first buyer. Then what ends when a home changes, and what nobody else gets. */
export default async function walk({ db, ...tools }) {
  await withoutLookups(db, () => homes({ db, ...tools }));
}

async function homes({ assert, cast, db, fine, id, open, request, step }) {
  // Advice of the development server about the first photo in view.
  fine(/Largest Contentful Paint/);
  const [owner, buyer, waiting, other, admin] = await Promise.all([
    cast.newcomer("SELLER", { access: "APPROVED", name: "Nell Harper" }), cast.buyer("Maya Reed"), cast.buyer("Omar Ruiz"),
    cast.seller("Theo Marsh", [{ photos: ["house-1"] }, {}]), cast.admin(),
  ]);
  const homesOf = async (who) => (await db.query(`SELECT * FROM public."SellerProperty" WHERE "ownerUserId" = $1 ORDER BY "createdAt"`, [who.id])).rows;
  const photosOf = async (homeId) => (await db.query(`SELECT id FROM public."PropertyImage" WHERE "propertyId" = $1 AND "propertyIdentityVersion" < 1000000 ORDER BY "sortOrder"`, [homeId])).rows.map((photo) => photo.id);
  const talks = async (homeId) => (await db.query(`SELECT phase, end_reason AS why FROM app_private.deals WHERE property_id = $1 ORDER BY phase, why`, [homeId])).rows.map(({ phase, why }) => why ?? phase);
  /** Two quick presses, as with a double click. */
  const twice = (page, words) => page.evaluate(`(() => { const send = [...document.querySelectorAll("button[type=submit]")].find((button) => button.getClientRects().length && button.textContent === ${JSON.stringify(words)}); send.click(); send.click(); })()`);
  const street = `1412 Sample ${id} Ave`;
  const [phone, desk] = await Promise.all([open(owner, undefined, { width: 375 }), open(owner)]);
  const folder = mkdtempSync(path.join(tmpdir(), "liber-homes-"));
  const file = (name, content) => { writeFileSync(path.join(folder, name), content); return path.join(folder, name); };

  /** An address typed by hand, because the lookup has nothing to say. */
  const typeAddress = async (page, zip) => {
    await page.fill("Address", street);
    await page.see("Addresses can't be looked up right now");
    await page.click("Enter it yourself");
    await page.fill("ZIP code", zip);
    await page.click("House");
  };

  try {
    let homeId;
    await step("a home is added by hand on a phone, only in the county, and only once", async () => {
      fine(/50\d \(.*property\/addresses/);
      await phone.go(`/seller/properties/new?next=/buyers/${buyer.profileId}`, { status: 200 });
      await typeAddress(phone, "92101"); // San Diego
      // Loaded anew in the middle of it, it is all still there.
      await phone.evaluate("void (window.before = true, location.reload())");
      const box = "[...document.querySelectorAll('input')].find((input) => input.labels?.[0]?.textContent.startsWith('ZIP code'))?.value";
      for (let tries = 0; await phone.evaluate(`window.before ? null : ${box}`).catch(() => null) !== "92101"; tries += 1) { assert(tries < 300, "The typed address is gone."); await sleep(100); }
      await phone.drawn();
      await phone.click("Add home");
      await phone.see("LiberDoor only covers Los Angeles County.");
      await phone.fill("ZIP code", "91104");
      await phone.see("Add home");
      await twice(phone, "Add home");
      await phone.at(/^\/seller\/properties\/[^/]+\/edit\?next=/);
      await phone.see("Back to the buyer");
      const [home, ...more] = await homesOf(owner);
      assert.deepEqual([home.addressLine1, home.city, home.zip, home.propertyType, more.length], [street, "Pasadena", "91104", "HOME", 0]);
      homeId = home.id;
      // Right after the first press the same address only means that somebody pressed twice.
      await db.query(`UPDATE public."SellerProperty" SET "createdAt" = "createdAt" - interval '1 day' WHERE id = $1`, [homeId]);
      await desk.go("/seller/properties/new", { status: 200 });
      await typeAddress(desk, "91104");
      await desk.click("Add home");
      await desk.at(`/seller/properties/${homeId}/edit`);
      await desk.see("You have this home already");
    });

    await step("each part saves for itself, so two windows don't undo each other, and nothing typed is lost", async () => {
      await desk.fill("Bedrooms", "3");
      await desk.fill("Bathrooms", "2.5");
      await desk.fill("Size", "1,850");
      await phone.fill("Asking price", "1.15m");
      await phone.click("Save");
      await phone.see("Price saved");
      await desk.click("Save");
      await desk.see("Details saved");
      const [{ bathrooms, bedrooms, price, squareFeet }] = await homesOf(owner);
      assert.deepEqual([bedrooms, Number(bathrooms), squareFeet, Number(price)], [3, 2.5, 1_850, 1_150_000]);
      await phone.fill("Description", "Morning sun in the garden.");
      await phone.click("Back to the buyer");
      await phone.see("Discard your changes?");
      await phone.click("Keep editing");
      await phone.click("Save");
      await phone.see("Description saved");
      // The way to the next part takes along what is typed in this one.
      await desk.fill("Year built", "1948");
      await desk.click("Verify this home");
      await desk.settle();
      assert.equal(await desk.evaluate("location.hash"), "#ownership");
      assert.equal((await homesOf(owner))[0].yearBuilt, 1_948);
    });

    await step("what public records say is confirmed with one press, and then nothing is left to save", async () => {
      await db.query(`UPDATE public."SellerProperty" SET "providerPropertyId" = $2 WHERE id = $1`, [homeId, `06037-${id}`]);
      await desk.go(`/seller/properties/${homeId}/edit`, { status: 200 });
      await desk.click("Looks right");
      await desk.see("Details saved");
      await desk.gone("From public records.");
      await desk.settle();
      assert.equal(await desk.evaluate("document.querySelectorAll('[data-typed]').length"), 0, "The page still thinks that something is not saved.");
    });

    await step("photos: one that is broken stops nobody, the last can become the cover, and a deleted one comes back", async () => {
      fine(/422 \(.*\/finish/);
      await desk.upload("Add photos", PICTURE("house-2"), file("broken.jpg", "not a picture at all"), PICTURE("house-5"), PICTURE("house-6"));
      await desk.see("3 of 50");
      await desk.see("broken.jpg");
      await desk.click("Remove broken.jpg");
      const [first, second, third] = await photosOf(homeId);
      await desk.click("Photo 3 of 3: more");
      await desk.click("Make cover");
      await desk.settle();
      assert.deepEqual(await photosOf(homeId), [third, first, second]);
      await desk.click("Photo 2 of 3: more");
      await desk.click("Delete");
      await desk.see("2 of 50");
      await desk.see("Photo deleted");
      assert.deepEqual(await photosOf(homeId), [third, second]);
      await desk.click("Undo");
      await desk.see("3 of 50");
      await desk.settle();
      assert.deepEqual(await photosOf(homeId), [third, first, second]);
      // Chosen once more after a break, only what is missing is sent.
      await desk.upload("Add photos", PICTURE("house-5"), PICTURE("house-6"));
      await desk.see("2 photos were here already.");
      assert.equal((await photosOf(homeId)).length, 3);
    });

    await step("photos with the keyboard: it always stands somewhere, and what can be done is said", async () => {
      const focus = (js) => desk.evaluate(`document.activeElement${js}`);
      await desk.click("Select");
      await desk.see("Choose photos to delete.");
      await desk.press("Escape");
      await desk.see("Drag a photo to move it.");
      await desk.click("Photo 2 of 3: more");
      await desk.click("Move");
      await desk.see("Use the arrow keys, or Earlier and Later, then Done.");
      await desk.click("Done");
      assert.equal(await focus(".closest('[data-id]')?.dataset.id"), (await photosOf(homeId))[1]);
      await desk.click("Photo 3 of 3");
      await desk.click("Make cover");
      await desk.see("Cover photo");
      assert.equal(await focus(".textContent"), "Cover photo");
      await desk.click("Done");
      await desk.settle();
    });

    await step("two papers and the seller's word go to a reviewer, and the open page says when the home is ready", async () => {
      await phone.click("Send for review");
      await phone.see("Confirm that you own this home or may sell it.");
      await phone.click("I own this home, or I may sell it for its owner.");
      await phone.click("Send for review");
      await phone.see("Add both papers first.");
      await phone.upload("Tax bill or deed", file("bill.pdf", samplePdf(["Property tax bill", street])));
      await phone.see("bill.pdf");
      await phone.upload("Photo ID", PICTURE("house-1"), PICTURE("house-2")); // both sides
      await phone.see("2 pages");
      await phone.evaluate("void (window.button = [...document.querySelectorAll('#ownership button')].find(({ textContent }) => textContent === 'Send for review'))");
      await phone.click("Upload");
      await phone.see("Photo ID.pdf Uploaded"); // Its name alone is there from the beginning.
      await phone.settle();
      assert(await phone.evaluate("button.isConnected"), "Whoever presses the button while the last paper arrives presses nothing.");
      await phone.click("Send for review"); // the tick is still there
      await phone.see("In review since today");
      const page = await open(admin, `/admin/homes/${homeId}`);
      await page.click("Approve");
      await page.see("Verified by");
      await phone.see("Ownership verified");
      await phone.see("We'll tell you about new buyers.");
      await phone.go("/seller/properties", { status: 200 });
      await phone.see("$1,150,000");
      await phone.click("Find buyers");
      await phone.at(/^\/\?home=/);
    });

    await step("the bars say how many buyers fit at a price before it is saved, and a press takes that price", async () => {
      const page = `/seller/properties/${homeId}/edit`;
      const bars = "css=#price svg[preserveAspectRatio=none]"; // their middle is $950,000
      const said = (where) => where.evaluate(`document.querySelector("#price .field-hint")?.innerText`);
      await Promise.all([desk, phone].map((where) => where.go(page, { status: 200 })));
      await desk.click("Yard"); // both buyers of this walk want one
      await desk.click("Save");
      await desk.see("Details saved");

      // A finger that scrolls past, even over the rail, changes nothing. One that taps does.
      const finger = async (css, { across = 0.5, up = 0 } = {}) => {
        const { top, x, y } = await phone.evaluate(`(() => { const one = document.querySelector("#price ${css}"); one.scrollIntoView({ block: "center" }); const { height, width, x, y } = one.getBoundingClientRect(); return { top: scrollY, x: x + width * ${across}, y: y + height / 2 }; })()`);
        const touch = (type, ...touchPoints) => phone.send("Input.dispatchTouchEvent", { touchPoints, type });
        await touch("touchStart", { x, y });
        for (let moved = 15; moved <= up; moved += 15) await touch("touchMove", { x, y: y - moved });
        await touch("touchEnd");
        for (let last, now = top, tries = 0; up && (now === top || now !== last); tries += 1) {
          assert(tries < 60, "The finger did not scroll the page.");
          await phone.settle(0.1);
          [last, now] = [now, await phone.evaluate("scrollY")];
        }
      };
      await phone.see("Highest demand");
      await finger("input[type=range]", { up: 150 }); // from the edge of the handle
      await finger("input[type=range]", { across: 0.8, up: 150 });
      assert.match(await said(phone), / at \$1,150,000$/);
      await finger("svg[preserveAspectRatio=none]");
      await phone.see("buyers fit at $950,000");
      await phone.click("Undo");
      assert.match(await said(phone), / at \$1,150,000$/);

      await desk.hover(bars);
      await desk.see("buyers fit at $950,000");
      assert.match(await said(desk), / at \$1,150,000$/);
      await desk.click(bars);
      const promised = await said(desk);
      assert.match(promised, /^\d+ buyers fit at \$950,000$/);
      await desk.click("Save");
      await desk.see("Price saved");
      assert.equal(await desk.evaluate("!dispatchEvent(new Event('beforeunload', { cancelable: true }))"), false, "Closing the tab would ask, although the price is saved.");
      assert.equal(Number((await homesOf(owner))[0].price), 950_000);
      // A digit is missing. Ten minutes later every invited buyer would hear of it.
      await desk.fill("Asking price", "95000");
      await desk.click("Save");
      await desk.see("Save $95,000?");
      await desk.click("Cancel");
      assert.equal(Number((await homesOf(owner))[0].price), 950_000);
      await desk.click("Undo");
      // The box at the side counts the saved price by itself. Other walks bring buyers in, so one look may fall between two counts.
      for (let tries = 0; !(await desk.evaluate(`[...document.querySelectorAll("aside p")].some((one) => one.innerText && document.querySelector("#price .field-hint").innerText.startsWith(one.innerText + " at "))`)); tries += 1) {
        assert(tries < 4, `Under the price: ${await said(desk)}, but the box at the side says something else.`);
        await desk.go(page, { status: 200 });
      }
    });

    const [house, spare] = other.homeIds;
    const { conversationId } = await cast.invite(other, buyer, { answered: true });
    const [page, reader] = await Promise.all([open(other, "/seller/properties"), open(buyer, `/messages/${conversationId}`, { width: 375 })]);
    await step("a buyer's question is the seller's next step, on the home and in the menu, until it is answered", async () => {
      await page.see("1 chat");
      assert(!(await page.text()).includes("Your turn"), "Nobody has asked anything yet.");
      await reader.fill("Message to Theo", "Is the roof new?");
      await reader.click("Send");
      await page.hear("Answer Maya");
      assert.match(await page.evaluate("document.querySelector('.shell-nav a[href=\"/seller/properties\"]').textContent"), /^\d?Homes, 1 waiting for you$/);
      await page.click("Answer Maya");
      await page.at(`/messages/${conversationId}`);
      await page.fill("Message to Maya", "From last year.");
      await page.click("Send");
      await page.gone("waiting for you");
      await page.go(`/seller/properties/${house}/edit`, { status: 200 });
      await page.see("Find buyers");
    });

    await step("another address is another home: what ends is said with numbers first, and then it ends for everybody", async () => {
      await cast.invite(other, waiting);
      await page.go(`/seller/properties/${house}/edit`, { status: 200 });
      await page.see("2 invited, ");
      await page.click("Change address");
      await page.fill("Street address", `77 Sample ${id} Lane`);
      await page.click("Save");
      await page.see("1 chat and 1 open invite end. The buyers are told.");
      await page.click("Back");
      await page.see("Street address");
      assert.deepEqual(await talks(house), ["OPEN", "WAITING"]);
      await page.click("Save");
      await page.click("It's another home");
      await page.see("Its photo is no longer shown.");
      await sleep(600); // a red button does not take the second half of a double click
      await page.click("Change the address");
      await page.see("Address saved");
      await page.see("Not verified yet");
      assert.deepEqual(await talks(house), ["HOME_CHANGED", "HOME_CHANGED"]);
      await reader.see("This home is no longer available.");
      assert.equal(await reader.evaluate("document.querySelector('[data-chat] p[aria-live]').textContent"), "This home is no longer available.", "A screen reader hears another end.");
    });

    await step("from a buyer to what the home still lacks, and back without what was only typed", async () => {
      const buyers = `/buyers/${waiting.profileId}?home=${house}`;
      const page = await open(other, buyers);
      await page.click("Verify this home");
      await page.see("Back to the buyer");
      assert.equal(await page.evaluate("location.pathname + location.hash"), `/seller/properties/${house}/edit#ownership`);
      // A look at the home as buyers see it, and the way back to the buyer is still there.
      await page.click("Preview as a buyer");
      await page.see("Edit");
      await page.click("css=main .back-link");
      await page.see("Back to the buyer");
      await page.fill("Asking price", "777000");
      await page.click("Back to the buyer");
      await page.click("Discard");
      await page.at(buyers);
      assert.notEqual(Number((await homesOf(other)).find((one) => one.id === house).price), 777_000);
    });

    await step("an archived home leaves the list, comes back with one press, and what ended stays ended", async () => {
      await cast.invite(other, waiting, { home: 1 });
      const page = await open(other, "/seller/properties");
      const { addressLine1: name } = (await homesOf(other)).find((home) => home.id === spare);
      await page.click(`More for ${name}`);
      await page.click("Archive");
      await page.see("1 open invite ends. The buyer is told.");
      await sleep(600);
      await page.click("Archive");
      await page.see("Home archived");
      await page.click("Archived");
      await page.see(name);
      await page.click("Bring it back");
      await page.see("Home is back on your list");
      assert.equal((await homesOf(other)).find((home) => home.id === spare).archivedAt, null);
      assert.deepEqual(await talks(spare), ["HOME_ARCHIVED"]);
    });

    await step("nobody else opens a home, its papers or its photos, or sends files for it", async () => {
      const [photo] = await photosOf(homeId);
      const { rows: [paper] } = await db.query(`SELECT id FROM public."VerificationDocument" WHERE "propertyId" = $1 LIMIT 1`, [homeId]);
      await Promise.all([`/seller/properties/${homeId}`, `/seller/properties/${homeId}/edit`].flatMap((address) => [
        request(null, address, { expect: 307 }), request(buyer, address, { expect: [307, 404] }), request(other, address, { expect: 404 }),
      ]));
      await Promise.all([`/api/property-images/${photo}?w=320`, `/api/documents/${paper.id}`].flatMap((address) => [
        request(owner, address), request(other, address, { expect: 404 }), request(buyer, address, { expect: 404 }), request(null, address, { expect: [401, 404] }),
      ]));
      const pdf = samplePdf(["Bill"]);
      const start = (purpose, more) => ({ body: { id: randomUUID(), name: "bill.pdf", purpose, size: pdf.length, type: "application/pdf", ...more } });
      const bill = { evidence: "PROPERTY_ADDRESS_PROOF", homeId: house, kind: "OWNERSHIP", version: 2 }; // its second address
      const mine = start(bill);
      const { json: { url } } = await request(other, "/api/uploads", mine);
      await Promise.all([
        request(owner, "/api/uploads", { ...start(bill), expect: 404 }),
        request(owner, "/api/uploads", { ...start({ homeId: house, kind: "PHOTO", version: 2 }, { type: "image/jpeg" }), expect: 404 }),
        request(buyer, "/api/uploads", { ...start(bill), expect: [403, 404] }),
        request(other, "/api/uploads", { ...start(bill), expect: 403, origin: "https://elsewhere.example" }),
        request(owner, `/api/uploads/${mine.body.id}/finish`, { body: {}, expect: [404, 410] }),
        request(other, `/api/uploads/${NOBODY}/finish`, { body: {}, expect: [404, 410] }),
      ]);

      // With the storage service itself only the signed address works, whoever asks.
      const { access_token: token } = JSON.parse(Buffer.from(other.cookies.map(({ value }) => value).join("").replace(/^base64-/, ""), "base64url"));
      const put = (address, headers = {}) => fetch(address, { body: pdf, headers: { "Content-Type": "application/pdf", ...headers }, method: "PUT" });
      const direct = `${new URL(url).origin}/storage/v1/object/verification-documents/${other.id}/${randomUUID()}/file`;
      assert(!(await put(direct, { Authorization: `Bearer ${token}` })).ok, "A person can store files past the site.");
      assert((await put(url)).ok, "The signed address does not work.");
      await request(other, `/api/uploads/${mine.body.id}/finish`, { body: {} });

      const { text } = await request(owner, "/seller/properties/new?next=//elsewhere.example/buyers/1");
      assert(!/href="[^"]*elsewhere\.example/.test(text), "The way back leads to another site.");
    });
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

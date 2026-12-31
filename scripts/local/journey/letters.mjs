import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { samplePdf } from "../people.mjs";

export const title = "Letters of intent";

const NOBODY = "00000000-0000-4000-8000-000000000001";

/**
 * A seller comes to terms with one buyer, by way of a counter, while another one gets a no and runs out of time, each in
 * a window of its own. Nobody else learns of it.
 */
export default async function walk({ assert, cast, clock, db, fine, open, request, step }) {
  // Advice of the development server about the first photo in view.
  fine(/Largest Contentful Paint/);
  const [maya, omar, nora, sven] = await Promise.all([
    cast.buyer("Maya Reed"), cast.buyer("Omar Ruiz", { badges: [] }), cast.seller("Nora Ellison", [{ photos: ["house-1"], price: 1_150_000 }]), cast.buyer("Sven Stranger"),
  ]);
  const [talk, second] = [await cast.invite(nora, maya, { answered: true }), await cast.invite(nora, omar, { answered: true })];
  const lettersIn = async ({ conversationId }) => (await db.query(`SELECT id, status::text FROM public."LoiNegotiation" WHERE "conversationId" = $1 ORDER BY attempt`, [conversationId])).rows;
  const newestTerms = async ({ conversationId }) => (await db.query(
    `SELECT version.terms FROM public."LoiRevision" version JOIN public."LoiNegotiation" letter ON letter.id = version."negotiationId"
     WHERE letter."conversationId" = $1 ORDER BY version."submittedAt" DESC LIMIT 1`, [conversationId],
  )).rows[0].terms;
  const told = async ({ id }, type) => (await db.query(`SELECT count(*)::int AS times FROM public."Notification" WHERE "userId" = $1 AND type::text = $2`, [id, type])).rows[0].times;
  const go = (page, address) => page.go(address, { status: 200 });
  /**
   * The main button of the dialog in front, and what the page says after it. Pressed twice, because people do that. A red one
   * takes nothing in its first half second. `letterId`: somebody has put another letter into the form.
   */
  const confirm = async (page, words, letterId) => {
    const press = `(() => {
      const button = () => document.querySelector("dialog[open] button[type=submit]");
      if (!button() || button().matches("[data-early]")) return false;
      if (${Boolean(letterId)}) button().form.elements.letterId.value = "${letterId}";
      button().click(); button().click();
      let wasBusy = window.__again = false;
      const look = () => {
        if (!button()) return;
        if (button().matches("[data-busy]")) wasBusy = true;
        else if (wasBusy) window.__again = true;
        requestAnimationFrame(look);
      };
      look();
      return true;
    })()`;
    for (let tries = 0; !(await page.evaluate(press)); tries += 1) { assert(tries < 100, "No dialog has opened."); await sleep(50); }
    // Whoever could go back to a letter now would write on while it goes out.
    assert(await page.evaluate(`(async () => {
      if (!document.querySelector("dialog[open] form[aria-busy=true]")) return true;
      document.querySelector("dialog[open] button[aria-label=Close]").click();
      for (let turn = 0; turn < 9; turn += 1) await null;
      return document.querySelector("dialog[open]") !== null;
    })()`), "The dialog could be closed while something was being sent.");
    // A busy computer can keep the development server from answering anybody for ten seconds.
    await page.see(words, { seconds: 30 });
    // Beside a page that has not changed yet, it would look as if nothing had happened.
    assert(letterId || !(await page.evaluate("window.__again")), `The button could be pressed again before the page said "${words}".`);
  };
  const priceIn = (page) => page.evaluate("document.querySelector('input[data-large]').value");
  const draftOf = (id) => `/api/loi/negotiations/${id}/draft`;
  const pdfOf = (id) => `/api/loi/negotiations/${id}/pdf`;
  // Nora answers Maya at her desk, and Omar in the office.
  const [phone, tablet, desk, laptop, office] = await Promise.all([open(maya, undefined, { width: 375 }), open(maya, undefined, { width: 768 }), open(nora), open(omar), open(nora)]);

  const letter = await step("four questions make a first letter, and closing the page loses nothing", async () => {
    await go(phone, `/messages/${talk.conversationId}`);
    await phone.click("Write a letter of intent");
    await phone.see("What price do you propose?");
    await phone.fill("Price", "1.12M");
    // What it comes to is an estimate, and shows how it comes about.
    await phone.click("Estimated cash needed");
    await phone.see("Other closing costs");
    await phone.press("Escape");
    await phone.gone("Other closing costs");
    assert.equal(await priceIn(phone), "1,120,000");
    await phone.see("Is the home inside the City of Los Angeles?");
    await phone.see("Our map says no.");
    await phone.click("Continue");
    await phone.see("How will you pay?");
    await phone.see("You can change this until Nora answers.");
    // As her profile says.
    assert(await phone.evaluate("[...document.querySelectorAll('input')].some(({ value }) => value === '$260,000')"), "The down payment is not the one of her profile.");
    await phone.fill("Lender", "Pacific Home Loans");
    await phone.fill("Email", "loans@pacific.example");
    await phone.fill("Phone", "310 555 0142");
    await phone.click("Continue");
    await phone.see("How much time do you need?");
    await phone.fill("Inspection contingency", "2 weeks");
    await phone.see("Saved");
    const [{ id }] = await lettersIn(talk);
    await go(phone, `/negotiations/${id}`);
    // It goes on where she left.
    await phone.see("How much time do you need?");
    await phone.click("Continue");
    await phone.see("Who is buying?");
    // As in her account.
    const known = await phone.evaluate("[...document.querySelectorAll('input')].map(({ value }) => value)");
    for (const value of ["Maya Reed", maya.email]) assert(known.includes(value), `"${value}" has to be typed again.`);
    await phone.fill("Phone", "626 555 0101");
    await phone.click("Continue");
    await phone.see("Check your LOI");
    for (const words of ["Pacific Home Loans", "14 days"]) await phone.see(words);
    // Her agent reads it first, on paper: only the letter, and that it is a draft.
    await phone.send("Emulation.setEmulatedMedia", { media: "print" });
    const paper = await phone.evaluate("document.body.innerText");
    await phone.send("Emulation.setEmulatedMedia", { media: "" });
    for (const words of ["Draft of a letter of intent, $1,120,000", "Not submitted.", "Pacific Home Loans"]) assert(paper.includes(words), `"${words}" is not on paper.`);
    assert.doesNotMatch(paper, /cash needed|Change|Print or save|Only you see/i, "Something of the page is on the paper.");
    return `/negotiations/${id}`;
  });

  await step("it goes out once, and the seller sees it come in", async () => {
    await go(desk, "/negotiations");
    await desk.see("No LOIs yet");
    // Whoever has the chat open sees the letter there, and nothing at the edge of the screen says it again.
    const chat = await open(nora, `/messages/${talk.conversationId}`);
    await chat.see("Message");
    await chat.evaluate("void (window.said = '', window.watch = setInterval(() => { said += document.querySelector('.toast')?.innerText ?? ''; }, 50))");
    await phone.click("Continue");
    await phone.see("Your LOI to Nora");
    await confirm(phone, "Waiting for Nora");
    assert.deepEqual((await lettersIn(talk)).map(({ status }) => status), ["AWAITING_SELLER_RESPONSE"]);
    await desk.hear("$1,120,000");
    await chat.hear("Answer LOI");
    await sleep(3_000);
    assert.doesNotMatch(await chat.evaluate("clearInterval(watch), said"), /letter of intent/);
    assert.match(await chat.text(), /Letter of intent \(LOI\)\s+\$1,120,000[^]*Reply by/, "The letter is not in the chat.");
    await desk.click("Maya R.");
    await desk.see("Your turn");
    await desk.see("$30,000 below your asking price");
  });

  // With Maya it goes on to a yes.
  const counter = () => step("a counter marks what is different, and a private cost stays private", async () => {
    await desk.click("Add your own costs");
    await desk.fill("Your agent's commission", "2.5%");
    await desk.click("Save");
    await desk.see("Change your own costs");
    assert.equal(await desk.evaluate("document.activeElement.innerText"), "Change your own costs", "The keyboard has lost its place.");
    await desk.click("Counter");
    await desk.see("Your counter");
    // A second thought: what was written goes, and the letter is back.
    await desk.fill("Price", "1,199,000");
    await desk.click("Discard changes");
    await desk.click("css=dialog[open] button[type=submit]");
    await desk.see("Your turn");
    await desk.click("Counter");
    await desk.see("Your counter");
    await desk.click("Change closing");
    // What nobody can read does not disappear with its line.
    await desk.fill("Closing", "next month");
    await desk.click("Change inspection contingency");
    await desk.see("Enter a number of days, like 30.");
    assert(await desk.evaluate("[...document.querySelectorAll('input')].some(({ value }) => value === 'next month')"), "What she typed is gone.");
    await desk.fill("Price", "1140000");
    await desk.click("Cancel");
    assert.equal(await priceIn(desk), "1,140,000", "More was taken back than the line.");
    await desk.click("Change closing");
    await desk.fill("Closing", "45 days");
    await desk.press("Enter");
    await desk.click("Review counter");
    await desk.see("Your counter to Maya");
    await confirm(desk, "Waiting for Maya");
    for (const words of ["Counter from Nora", "was $1,120,000", "Before: 30 days after the contract", "Your turn"]) await phone.hear(words);
    // 2.5 % of $1,140,000, however it may be written.
    const secret = /bps\W+250\b|28,500|2850000/;
    assert.match((await request(nora, letter)).text, secret);
    await Promise.all([letter, `${letter}?version=1`, "/negotiations", `/messages/${talk.conversationId}`].map(async (address) => assert.doesNotMatch((await request(maya, address)).text, secret, address)));
  });

  const devices = () => step("two devices never overwrite each other", async () => {
    // The server's no to the slower one shows up in its console.
    fine(/409 \(Conflict\).*\/draft/);
    await Promise.all([phone, tablet].map((page) => go(page, `${letter}?edit`)));
    await phone.click("Change closing");
    await phone.fill("Closing", "35");
    await phone.press("Enter");
    await phone.see("Saved");
    await tablet.fill("Price", "1,130,000");
    await tablet.see("You changed this LOI in another tab or on another device");
    // It comes while somebody types. Their next key answers nothing.
    await tablet.press("Enter");
    await tablet.click("This one");
    await tablet.gone("You changed this LOI in another tab or on another device");
    await tablet.see("Saved");
    await tablet.click("Review counter");
    await confirm(tablet, "Waiting for Nora");
    const { closingDays, price } = await newestTerms(talk);
    assert.deepEqual({ closingDays, price }, { closingDays: 45, price: 113_000_000 });
    await desk.hear("Counter from Maya");
    // The other window follows by itself: there is nothing left to edit in it.
    await phone.hear("Waiting for Nora");
  });

  const agree = () => step("a yes makes it the same for both, and gives them the paper", async () => {
    const { id } = (await lettersIn(talk)).at(-1);
    await request(nora, pdfOf(id), { expect: 409 });
    await desk.evaluate("scrollTo(0, 900); null");
    await desk.click("Agree to terms");
    await desk.see("Agree to terms for contract preparation?");
    await Promise.all([confirm(desk, "Terms aligned"), phone.hear("Terms aligned")]);
    // The button is gone. Eyes and keyboard go on where the page says what has become of it.
    for (let tries = 0; !(await desk.evaluate("scrollY === 0 && document.activeElement.innerText === 'Terms aligned'")); tries += 1) { assert(tries < 40, "The page stays where the button was."); await sleep(50); }
    await Promise.all([maya, nora].map(async (who) => {
      const { headers, text } = await request(who, pdfOf(id));
      assert(headers.get("content-type") === "application/pdf" && text.startsWith("%PDF-"), `${who.name} does not get a PDF.`);
    }));
    assert.deepEqual([await told(maya, "LOI_AGREED"), await told(nora, "LOI_AGREED")], [1, 0]);
    const { text } = await request(nora, `${letter}?version=1`);
    assert(text.includes("$1,120,000") && text.includes("counter on"), "The first version can no longer be read, or does not say what became of it.");
    // Whoever prepares the agreement needs to know who sells.
    await desk.click("Add your contact");
    await desk.fill("Legal name", "Nora Ellison");
    await desk.fill("Phone", "626 555 0199");
    await confirm(desk, "Change your contact");
    await go(phone, `/negotiations/${id}`);
    await phone.see("Nora Ellison");
    // She has found her home, so she leaves the search from here. Nora sees nothing of it.
    const isNow = async (wanted) => {
      const status = async () => (await db.query(`SELECT status::text FROM public."BuyerProfile" WHERE id = $1`, [maya.profileId])).rows[0].status;
      for (let tries = 0; (await status()) !== wanted; tries += 1) { assert(tries < 100, `Her profile is not ${wanted}.`); await sleep(100); }
    };
    await phone.see("Found your home?");
    await phone.click("css=[role=switch]");
    await phone.see("Your chats go on.");
    await isNow("PAUSED");
    await phone.click("Undo");
    await phone.see("They see this profile and can invite you.");
    await isNow("ACTIVE");
    assert(!(await desk.evaluate("document.body.innerText")).includes("Found your home?"), "The seller reads what is for the buyer.");
  });

  // Omar has a harder time.
  const loan = () => step("a loan needs a pre-approval, which can be added in the letter", async () => {
    await go(laptop, `/messages/${second.conversationId}`);
    await laptop.click("Write a letter of intent");
    await laptop.see("What price do you propose?");
    // The same letter as Maya's first, in his name.
    const [{ id }] = await lettersIn(second);
    const terms = { ...firstOfMaya, buyerContact: { company: "", email: "omar@example.com", name: "", phone: "626 555 0102" }, buyerName: "Omar Ruiz", price: 111_000_000 };
    await request(omar, draftOf(id), { body: { sequence: 0, terms, version: 0 }, method: "PUT" });
    await go(laptop, `/negotiations/${id}?step=check`);
    await laptop.see("Check your LOI");
    await laptop.click("Continue");
    await laptop.see("Upload your pre-approval letter first.");
    assert.equal(await laptop.evaluate("document.activeElement.innerText"), "Choose file", "The keyboard is not where the letter is missing.");
    const folder = mkdtempSync(path.join(tmpdir(), "liber-letter-"));
    try {
      const file = path.join(folder, "letter.pdf");
      writeFileSync(file, samplePdf(["Pre-approval letter", "Omar Ruiz, up to $900,000"]));
      await laptop.upload("Pre-approval letter", file);
      await laptop.see("Your pre-approval letter is waiting for review.");
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
    await laptop.click("Continue");
    await laptop.see("Your LOI to Nora");
    await confirm(laptop, "Waiting for Nora");

    // Somebody else's letter put into his own form changes nothing.
    await laptop.click("Withdraw");
    await laptop.see("Withdraw this version?");
    await confirm(laptop, "This is no longer available.", (await lettersIn(talk))[0].id);
    assert(!(await lettersIn(talk)).some(({ status }) => status === "WITHDRAWN"), "He has withdrawn her letter.");
    await Promise.all([
      request(omar, draftOf(id), { body: { sequence: 1, terms, version: 0 }, expect: 403, method: "PUT", origin: "https://elsewhere.example" }),
      ...[{ price: -1 }, { sellerAgent: { bps: 250 } }].map((wrong) => request(omar, draftOf(id), { body: { sequence: 1, terms: { ...terms, ...wrong }, version: 0 }, expect: 400, method: "PUT" })),
    ]);
  });

  const no = () => step("no ends it, and the buyer can begin again where it ended", async () => {
    await go(office, `/negotiations/${(await lettersIn(second))[0].id}`);
    // A question about the letter is open when somebody else answers it. It goes, and the keyboard finds a place on the page.
    if (!(await laptop.evaluate("document.querySelector('dialog[open]') !== null"))) await laptop.click("Withdraw");
    await laptop.see("Withdraw this version?");
    await office.click("Decline");
    await office.see("Decline these terms?");
    await confirm(office, "Only Omar can start a new LOI.");
    await laptop.hear("Nora declined these terms");
    await laptop.gone("Withdraw this version?");
    for (let tries = 0; (await laptop.evaluate("document.activeElement.tagName")) !== "H1"; tries += 1) { assert(tries < 60, "The keyboard starts again at the top of the page."); await sleep(50); }
    await laptop.click("Start a new LOI");
    await laptop.see("Your new LOI");
    await laptop.click("Review LOI");
    await laptop.see("The same terms as before.");
    await confirm(laptop, "Waiting for Nora");
    await office.hear("Letter of intent (LOI) from Omar");
  });

  const late = () => step("when the time is up, what somebody was writing is kept, and they can go on", async () => {
    await office.click("Counter");
    await office.see("Your counter");
    await office.fill("Price", "1,150,000");
    // Not the "Saved" of the navigation.
    await office.see("Back to the LOI\\s+Saved", { pattern: true });
    await office.evaluate("scrollTo(0, 300); null");
    // Versions cannot be changed, so the rules are off for this one step.
    const client = await db.connect();
    try {
      await client.query("BEGIN; SET LOCAL session_replication_role = replica");
      await client.query(
        `UPDATE public."LoiRevision" SET "submittedAt" = "submittedAt" - interval '49 hours', "responseDeadline" = "responseDeadline" - interval '49 hours'
         WHERE "negotiationId" IN (SELECT id FROM public."LoiNegotiation" WHERE "conversationId" = $1)`, [second.conversationId],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    // It is said where she writes, too, for a few seconds, and the page stays where she is.
    await Promise.all([office.hear("expired without a reply"), clock("Expire letters of intent").then(() => clock("Expire letters of intent"))]);
    assert.equal(await office.evaluate("Math.round(scrollY)"), 300, "The page has jumped while she was writing.");
    for (const who of [omar, nora]) assert.equal(await told(who, "LOI_EXPIRED"), 1, `${who.name} was told more or less than once.`);
    await laptop.hear("Nora didn't answer by");
    assert(await laptop.evaluate("[...document.querySelectorAll('h2')].some(({ textContent }) => textContent === 'Expired')"), "The page has another word for it than the list.");
    await office.click("Back to the LOI");
    await office.see("You didn't answer by");
    await office.click("Continue your changes");
    await office.see("Your counter");
    assert.equal(await priceIn(office), "1,150,000");
    await office.click("Review counter");
    await confirm(office, "Waiting for Omar");
    await laptop.hear("Counter from Nora");
  });

  const firstOfMaya = await newestTerms(talk);
  await Promise.all([counter().then(devices).then(agree), loan().then(no).then(late)]);

  const compare = () => step("the seller compares what came in for the home", async () => {
    await desk.click("Compare 2 LOIs");
    for (const words of ["Maya R.", "Omar R.", "$1,130,000", "$1,150,000", "Your cash before loan payoff"]) await desk.see(words);
  });

  const reuse = () => step("the usual terms of an earlier letter come over in one press, and go back in one", async () => {
    await office.click("Change it");
    await office.see("Correct your counter");
    await office.click("Use terms from an earlier LOI");
    await office.see("Price, financing, names and quotes stay as they are here.");
    await office.click("45 days after the contract");
    await office.see("Taken from 100 Nora");
    await office.see("45 days after the contract");
    assert.equal(await priceIn(office), "1,150,000", "The price of the other letter came along.");
    await office.click("Undo");
    await office.gone("Taken from");
    await office.see("30 days after the contract");
  });

  const strangers = () => step("a letter is between two people", async () => {
    const { id } = (await lettersIn(talk)).at(-1);
    const body = { sequence: 1, terms: firstOfMaya, version: 0 };
    const answers = (of) => Promise.all([
      request(sven, pdfOf(of), { expect: 404 }), request(sven, `/api/loi/negotiations/${of}/earlier`, { expect: 404 }), request(sven, draftOf(of), { body, expect: 404, method: "PUT" }),
    ]);
    const [real, made, list] = await Promise.all([
      answers(id), answers(NOBODY), request(sven, "/negotiations"), request(null, letter, { expect: 307 }),
      ...[letter, `${letter}?version=1`, `/negotiations/${id}`].map((address) => request(sven, address, { expect: 404 })),
    ]);
    assert.deepEqual(real.map(({ text }) => text), made.map(({ text }) => text));
    assert(!list.text.includes("Nora"), "A stranger's list names the seller.");
  });

  await Promise.all([compare(), reuse(), strangers()]);

  await step("a contract and a closing are said by hand, can be taken back, and the home goes to the archive as sold", async () => {
    const at = `/negotiations/${(await lettersIn(talk)).at(-1).id}`;
    await Promise.all([go(phone, at), go(desk, at)]);
    await phone.click("We have a contract");
    await Promise.all([confirm(phone, "From now on your contract counts."), desk.hear("Under contract")]);
    await desk.click("It fell through");
    await desk.see("Did the sale fall through?");
    await Promise.all([confirm(desk, "Fell through"), phone.hear("Start a new LOI")]);
    // Only who said so can take it back.
    await phone.gone("It's still on");
    await desk.click("It's still on");
    await Promise.all([confirm(desk, "From now on your contract counts."), phone.hear("Under contract")]);
    await phone.click("The sale closed");
    await Promise.all([confirm(phone, "Congratulations on your new home."), desk.hear("Maya says so.")]);

    // Nothing of Nora's has changed yet. Omar is still in contact about the home.
    const isAway = async () => (await db.query(`SELECT "archivedAt" IS NOT NULL AS away FROM public."SellerProperty" WHERE id = $1`, [nora.homeIds[0]])).rows[0].away;
    assert.equal(await isAway(), false, "A buyer can put a seller's home away.");
    await go(office, "/seller/properties");
    await office.click("Confirm the sale");
    await office.click("Mark the home as sold");
    await office.see("1 other buyer");
    await confirm(office, "Congratulations on the sale.");
    assert.equal(await isAway(), true, "The sold home is still among the others.");
    await go(office, "/seller/properties?show=archived");
    await office.see("Sold");

    // Omar reads that the home is gone, and nothing of a sale. Maya keeps the page of her home.
    await go(laptop, `/messages/${second.conversationId}`);
    await laptop.see("no longer available");
    assert(!/sold|sale/i.test(await laptop.evaluate("document.querySelector('main').innerText")), "The other buyer learns of the sale.");
    await go(phone, `/buyer/invites/${talk.inviteId}`);
    await phone.see("Nora");
    assert(await phone.evaluate("document.querySelector('main img[src*=\"property-images\"]') !== null"), "The home is taken from whoever bought it.");
  });
}

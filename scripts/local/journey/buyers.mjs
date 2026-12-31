import { setTimeout as sleep } from "node:timers/promises";

export const title = "Buyers";

const NOBODY = "00000000-0000-4000-8000-000000000001";

/** A seller gets to know buyers: opens them over the list, goes on to similar ones, notes, saves, hides, compares, blocks. Then who may not see them. */
export default async function walk({ assert, cast, db, fine, open, request, step }) {
  // Advice of the development server about the first photo in view, and React's to Next.js, which asks for a page only as
  // long as it is on its way.
  fine(/Largest Contentful Paint/, /This library called use\(\) to suspend/);
  // How an open page learns that its buyer is gone, and a note written without a connection.
  fine(/404 \(Not Found\) \S+\/current$/, /ERR_INTERNET_DISCONNECTED/);
  const dear = { budget: [30_000_000, 40_000_000] }; // Nobody else pays that much, so these two only have each other.
  const [maya, omar, sven, lena, kai, nora, theo, pending] = await Promise.all([
    cast.buyer("Maya Reed", { lot: [5_000, null] }), cast.buyer("Omar Ruiz", { beds: 2, budget: [700_000, 1_000_000] }), cast.buyer("Sven Stone", { budget: [1_500_000, 2_000_000] }),
    cast.buyer("Lena Lake", dear), cast.buyer("Kai Kern", dear),
    cast.seller("Nora Ellison", [{}, { beds: 2, features: ["YARD", "VIEW"], price: 1_900_000, type: "CONDO" }]), cast.seller("Theo Marsh"), cast.newcomer("SELLER", { access: "PENDING" }),
  ]);
  const page = ({ profileId }, home) => `/buyers/${profileId}${home ? `?home=${home}` : ""}`;
  const mark = (who, { profileId }, body, expect) => request(who, `/buyers/${profileId}/marks`, { body, expect });
  const marked = async (who, { profileId }) => (await db.query(`SELECT * FROM public."SellerBuyerMark" WHERE "sellerId" = $1 AND "buyerProfileId" = $2`, [who.id, profileId])).rows[0];
  /** The page shows at once what somebody did, and the database has it a moment later. */
  const stored = async (who, buyer, column) => {
    for (let tries = 0; !(await marked(who, buyer))?.[column]; tries += 1) {
      assert(tries < 50, `Never stored: ${column}.`);
      await sleep(100);
    }
  };
  const set = ({ profileId }, status) => db.query(`UPDATE public."BuyerProfile" SET status = $2 WHERE id = $1`, [profileId, status]);
  /** The buyer ends an invite, the way the site writes it down. Whoever looks at a page about it hears of it. */
  const end = ({ id }, inviteId, how) => db.query("SELECT app_private.end_invites($1::text[], $3, $2::uuid)", [[inviteId], id, how]);
  const listed = (tab) => tab.evaluate(`[...document.querySelectorAll("main [data-id]")].filter((row) => row.getClientRects().length).map(({ dataset }) => dataset.id)`);
  const [list, desk] = await Promise.all([open(nora, "/saved"), open(nora, page(maya))]);

  await step("the heart on a buyer's page reaches the list in the other window by itself", async () => {
    await list.see("No saved buyers yet");
    await desk.settle();
    await desk.click("Save Maya");
    await desk.see("Undo");
    await list.hear("Maya R.");
    await Promise.all([omar, sven, lena].map((buyer) => mark(nora, buyer, { mark: "SAVED" })));
  });

  await step("a buyer opens over the list, the arrow keys go through it, and Escape leads back to the same place", async () => {
    await desk.go("/saved", { status: 200 });
    await desk.see("4 buyers");
    const [first, second, third] = await listed(desk);
    await desk.click(`css=[data-id="${first}"] a[href^="/buyers/"]`);
    await desk.see("1 of 4");
    await desk.at(`/buyers/${first}`);
    // The arrow keeps the focus on the next page, and says who that is.
    await desk.click("Next buyer");
    await desk.see("2 of 4");
    const said = () => desk.evaluate(`[document.activeElement.getAttribute("aria-label"), document.getElementById(document.activeElement.getAttribute("aria-describedby"))?.textContent].join(": ")`);
    for (let tries = 0; !/^Next buyer: [A-Z][a-z]+ [A-Z]\., .*\$/.test(await said()); tries += 1) { assert(tries < 100, `The arrow only says "${await said()}".`); await sleep(50); }
    await desk.press("ArrowLeft");
    await desk.at(`/buyers/${first}`);
    await desk.press("ArrowRight", 2); // quicker than the pages come
    await desk.see("3 of 4");
    await desk.at(`/buyers/${third}`);
    await desk.press("ArrowLeft");
    await desk.at(`/buyers/${second}`);
    await desk.see("2 of 4");
    // A key in the very moment a page has come, and one right after it: both count.
    await desk.evaluate(`(() => {
      const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
      const { pathname } = location;
      const { replaceState } = history;
      history.replaceState = (...all) => {
        replaceState.apply(history, all);
        if (location.pathname === pathname) return;
        history.replaceState = replaceState;
        queueMicrotask(() => { press("ArrowRight"); setTimeout(press, 0, "ArrowRight"); });
      };
      press("ArrowLeft");
    })()`);
    await desk.see("3 of 4");
    await desk.at(`/buyers/${third}`);
    // Whoever closes on the way starts anew where they open the next one.
    await desk.press("ArrowLeft", 2);
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.click(`css=[data-id="${first}"] a[href^="/buyers/"]`);
    await desk.see("1 of 4");
    await desk.press("ArrowRight");
    await desk.at(`/buyers/${second}`);
    await desk.see("2 of 4");
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.gone("Your note");
    assert.equal(await desk.evaluate("document.querySelectorAll('dialog[open]').length"), 0);
    // The same address in a new window is a page of its own.
    const { text } = await request(nora, `/buyers/${second}`);
    assert(!text.includes("<dialog"), "A buyer opened directly comes in a dialog.");
  });

  await step("on a slow line a buyer is there with the press, and whoever leaves before the page has come stays on the list", async () => {
    const line = (latency) => desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency, offline: false, uploadThroughput: -1 });
    const isOver = () => desk.evaluate("document.querySelectorAll('dialog[open]').length === 1");
    const where = () => desk.evaluate("location.pathname");
    // Loaded anew and without pointing at anybody: the browser may still have a page that was there before, or have one already.
    await desk.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    await desk.go("/saved", { status: 200 });
    await desk.see("4 buyers");
    // Not the first one: a build loads the first buyer of a list ahead.
    const [first, second, third] = await listed(desk);
    const press = () => desk.click(`css=[data-id="${second}"] a[href^="/buyers/"]`);
    await line(4_000);
    await press();
    await desk.see("2 of 4");
    assert.deepEqual([await isOver(), await where()], [true, "/saved"], "The panel waited for the page.");
    await desk.press("Escape");
    await desk.gone("2 of 4");
    await sleep(5_000); // The page that was on its way has come by now.
    assert.deepEqual([await isOver(), await where()], [false, "/saved"], "A buyer opened after somebody had left.");
    // The arrows go on from there just as well, and one step back is still the list.
    await press();
    await desk.press("ArrowRight");
    await desk.see("3 of 4");
    await line(0);
    await desk.at(`/buyers/${third}`);
    await desk.press("Escape");
    await desk.at("/saved");
    // The menu that led to a form is closed when somebody comes back.
    await desk.click(`css=[data-id="${first}"] button[aria-haspopup=menu]`);
    await desk.click("css=a[role=menuitem][href^='/seller/invite/']");
    await desk.at(`/seller/invite/${first}`);
    await desk.press("Escape");
    await desk.at("/saved");
    assert.equal(await desk.evaluate("[...document.querySelectorAll('[role=menu]')].filter((menu) => menu.getClientRects().length).length"), 0, "The menu is still open.");
  });

  const invite = () => desk.evaluate(`[...document.querySelectorAll("main a")].find((link) => /^Invite/.test(link.innerText) && link.getClientRects().length)?.getAttribute("href")`);

  await step("the home decides how it fits, what is left to say, and where the invite leads", async () => {
    const parts = () => desk.evaluate(`[...document.querySelectorAll("main h2")].map((title) => title.innerText)`);
    await desk.go(page(maya, nora.homeIds[0]), { status: 200 });
    await desk.see("Fits every wish");
    // What fits is one line until somebody wants to read it.
    await desk.gone("In the area");
    await desk.click("css=main details summary");
    await desk.see("In the area");
    assert.equal(await invite(), `/seller/invite/${maya.profileId}?home=${nora.homeIds[0]}`);
    assert(!(await parts()).some((title) => title.includes("looks for")), "Every wish is said twice.");
    await desk.click("css=button[aria-label$='Choose another home']");
    await desk.click("css=[role=menuitem]:not([aria-current])");
    await desk.see("Fits 5 of 8 wishes");
    assert.equal(await invite(), `/seller/invite/${maya.profileId}?home=${nora.homeIds[1]}`);
    // Her other home suits Maya better, and one press goes on with it.
    await desk.click("fits every wish");
    await desk.see("Fits every wish");
    await desk.gone("Street fits every wish"); // the offer, not the word that it does
    assert.match(await desk.evaluate("new Promise((next) => setTimeout(next, 100)).then(() => document.activeElement.getAttribute('aria-label') ?? '')"), /Choose another home$/);
    await desk.click("css=button[aria-label$='Choose another home']");
    await desk.click("css=[role=menuitem]:not([aria-current])");
    await desk.see("Fits 5 of 8 wishes");
    // What misses stands open. Extras a home has none of are no misses. A condo has no lot, but nothing a buyer said gets lost.
    await desk.see("$650,000 over their budget");
    await desk.gone("None of them");
    await desk.click("5 wishes fit");
    await desk.see("None of them");
    await desk.see("What else Maya looks for");
    await desk.see("5,000 sqft or more");
  });

  await step("an answer shows after the way back from the chat, a new invite by itself, and the list stays underneath", async () => {
    const { conversationId, inviteId } = await cast.invite(nora, omar);
    await desk.go("/saved", { status: 200 });
    await desk.see("Invited to");
    await desk.evaluate("window.stayed = true; null");
    // The home is remembered from the buyer before, also on the way back from the form.
    const chosen = () => desk.evaluate(`document.querySelector("dialog[open] button[aria-label$='Choose another home']").getAttribute("aria-label").split(". ")[0]`);
    await desk.click(`css=[data-id="${maya.profileId}"] a[href^="/buyers/"]`);
    await desk.click("css=dialog[open] button[aria-label$='Choose another home']");
    await desk.click("css=[role=menuitem]:not([aria-current])");
    const home = await chosen();
    await desk.click("Invite Maya");
    await desk.at(/^\/seller\/invite\//);
    await desk.see("Which home?");
    await desk.press("Escape");
    await desk.at(/^\/buyers\//);
    await desk.see("Only you can see this");
    assert.equal(await chosen(), home, "The form forgot which home was chosen.");
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.gone("Invited to"); // the list compares with that home now, and the invite is for it
    // An open invite says so in the place of the button.
    await desk.click(`css=[data-id="${omar.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Waiting for a reply");
    assert.equal(await invite(), undefined);
    await desk.click("See your invite");
    await desk.at(`/messages/${conversationId}`);
    await end(omar, inviteId, "DECLINED");
    await desk.evaluate("history.back(); null");
    await desk.see("Omar declined this home");
    await cast.invite(nora, omar, { home: 1 });
    await desk.hear("Your other homes");
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.see("1 more home");
    assert(await desk.evaluate("window.stayed"), "The whole site was loaded anew.");
  });

  await step("similar buyers stand at the end of the page, and one of them is a step further, with the way back to the same place", async () => {
    const top = () => desk.evaluate(`document.querySelector("dialog[open] .overlay-body").scrollTop`);
    const toTheEnd = () => desk.evaluate(`document.querySelector("dialog[open] .overlay-body").scrollTo(0, 1e6); null`);
    const focused = () => desk.evaluate(`document.activeElement.closest("[data-id]")?.dataset.id`);
    await desk.click(`css=[data-id="${lena.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Only you can see this");
    await toTheEnd();
    await desk.see("Similar buyers");
    await toTheEnd();
    assert.deepEqual(await desk.evaluate(`[...document.querySelectorAll("dialog[open] [data-id]")].map(({ dataset }) => dataset.id)`), [kai.profileId]);
    const before = await top();
    await desk.evaluate(`document.querySelector('dialog[open] [data-id="${kai.profileId}"] a').focus({ preventScroll: true })`);
    await desk.press("Enter");
    await desk.see("Invite Kai");
    await desk.see("Lena L."); // the way back
    assert.equal(await top(), 0);
    await stored(nora, kai, "lastViewedAt");
    await desk.press("Escape");
    await desk.at(`/buyers/${lena.profileId}`);
    await desk.see("Invite Lena");
    assert.deepEqual([await top(), await focused()], [before, kai.profileId]);
    await sleep(500); // two quick presses count as one
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.gone("Invite Lena");
  });

  await step("opened buyers stand by day, last first, and say what they look for since", async () => {
    await db.query(`UPDATE public."BuyerProfile" SET "budgetMax" = 38000000, "criteriaChangedAt" = now() WHERE id = $1`, [kai.profileId]);
    await desk.go("/saved/viewed", { status: 200 });
    await desk.see("Today");
    assert.deepEqual((await listed(desk)).slice(0, 2), [kai.profileId, lena.profileId]);
    await desk.see("Was up to $40M");
    await desk.click(`css=[data-id="${kai.profileId}"] a[href^="/buyers/"]`);
    await desk.see("up to $38,000,000, was $40,000,000");
    await desk.press("Escape");
    await desk.at("/saved/viewed");
    await desk.gone("Was up to");
    // Nobody but the seller learns whom they opened, and others have no such list.
    await request(maya, "/saved/viewed", { expect: 404 });
    assert(!(await request(theo, "/saved/viewed")).text.includes("Kai K."), "Theo reads whom Nora opened.");
    await mark(nora, lena, { mark: "NONE" });
    await desk.click("css=main a[href='/saved']");
    await desk.see("3 buyers");
  });

  await step("a note saves itself, also when the page closes at once, and stays with whoever wrote it", async () => {
    await desk.click(`css=[data-id="${maya.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Only you can see this");
    await desk.fill("Your note", "Asked about the garden.");
    await desk.press("Escape");
    await desk.at("/saved");
    await desk.see("Asked about the garden.");
    await desk.go("/saved", { status: 200 });
    await desk.see("Asked about the garden.");
    await Promise.all([[theo, page(maya)], [maya, "/buyer/profile"]].map(async ([who, address]) => {
      assert(!(await request(who, address)).text.includes("Asked about the garden"), `${who.name} can read Nora's note.`);
    }));
    // Written without a connection, and the page left before there is one again.
    await desk.click(`css=[data-id="${sven.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Only you can see this");
    const connection = (offline) => desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline, uploadThroughput: -1 });
    await connection(true);
    await desk.fill("Your note", "Called from a tunnel.");
    await desk.see("You seem to be offline");
    await connection(false);
    await desk.go("/saved", { status: 200 });
    await desk.see("Called from a tunnel.");
    await stored(nora, sven, "note");
  });

  await step("hidden means gone from the list, and there are two ways back", async () => {
    await desk.click(`css=[data-id="${sven.profileId}"] button[aria-haspopup]`);
    await desk.click("Hide");
    await desk.see("2 buyers");
    await desk.click("Undo");
    await desk.see("3 buyers");
    await stored(nora, sven, "savedAt");
    await mark(nora, sven, { mark: "HIDDEN" });
    await desk.go("/saved/hidden", { status: 200 });
    await desk.see("1 buyer you won't see in your results");
    await desk.click("Show Sven again");
    await desk.see("Nobody hidden");
    await desk.see("Sven is no longer hidden"); // said once the server has it
    const { hiddenAt, savedAt } = await marked(nora, sven);
    assert.deepEqual([hiddenAt, savedAt], [null, null]);
    await mark(nora, sven, { mark: "SAVED" });
  });

  await step("buyers side by side: what sets them apart, and with a home how each one fits", async () => {
    await desk.go("/saved", { status: 200 });
    await desk.click("Compare Maya R.");
    await desk.see("Choose one more");
    await desk.click("Compare Omar R.");
    await desk.click("css=section[aria-label=Compare] a");
    await desk.at(/^\/saved\/compare\?ids=/);
    await desk.select("Your home", nora.homeIds[0]);
    await desk.see("Fits every wish");
    await desk.see("Fits 7 of 8 wishes");
    await desk.see("Invite again"); // Omar said no to this one
    await desk.see("Paying with");
    await desk.click("Only differences");
    await desk.gone("Paying with");
    await desk.see("$700,000 to $1,000,000");
    await desk.click("Take Omar R. out");
    await desk.see("Choose at least one more to compare");
    await desk.at(`/saved/compare?ids=${maya.profileId}&home=${nora.homeIds[0]}&only=differences`);
    // The page is read again without him, and then he comes back to it with the home that was chosen meanwhile.
    await desk.select("Your home", nora.homeIds[1]);
    await desk.at(`/saved/compare?ids=${maya.profileId}&home=${nora.homeIds[1]}&only=differences`);
    await desk.click("Undo");
    await desk.see("$700,000 to $1,000,000");
    await desk.at(`/saved/compare?ids=${maya.profileId},${omar.profileId}&home=${nora.homeIds[1]}&only=differences`);
    // On a phone it scrolls inside its own box, and the names stay in view.
    const phone = await open(nora, `/saved/compare?ids=${maya.profileId},${omar.profileId},${sven.profileId}`, { width: 375 });
    await phone.drawn();
    assert.equal(await phone.evaluate("document.documentElement.scrollWidth"), 375);
    await phone.evaluate("scrollTo(0, document.body.scrollHeight); null");
    assert(await phone.evaluate("document.querySelector('main ul:has(a[href^=\"/buyers/\"])').getBoundingClientRect().bottom") > 40, "The names scrolled away.");
  });

  await step("in a long list somebody is found by name or by a word of one's own note, also beyond the first page", async () => {
    const fred = await cast.seller("Fred Finch");
    await db.query(`INSERT INTO public."SellerBuyerMark" ("sellerId", "buyerProfileId", "savedAt", "updatedAt")
      SELECT $1, id, now(), now() FROM (SELECT profile_id id FROM app_private.listed_buyers WHERE profile_id <> ALL($2::text[]) ORDER BY 1 LIMIT 30) AS others`, [fred.id, [maya, omar, sven].map(({ profileId }) => profileId)]);
    // Saved first, so she stands last.
    await mark(fred, maya, { mark: "SAVED", note: "Wants a Saturday tour" });
    await db.query(`UPDATE public."SellerBuyerMark" SET "savedAt" = now() - interval '9 days' WHERE "sellerId" = $1 AND "buyerProfileId" = $2`, [fred.id, maya.profileId]);
    const tab = await open(fred, "/saved");
    await tab.see("31 buyers");
    assert(!(await listed(tab)).includes(maya.profileId));
    await tab.fill("Find by name or note", "satur");
    await tab.see("1 of 31 buyers");
    assert.deepEqual(await listed(tab), [maya.profileId]);
    await tab.fill("Find by name or note", "maya zeppelin");
    await tab.see("Nobody here matches.");
    await tab.fill("Find by name or note", "");
    await tab.see("31 buyers");
  });

  await step("a name of one very long word stays on the page", async () => {
    const { profileId } = await cast.buyer(`${"Wolfeschlegelstein".repeat(4)} Long`);
    const phone = await open(theo, `/buyers/${profileId}`, { width: 375 });
    await phone.see("Your note");
    assert.equal(await phone.evaluate("document.documentElement.scrollWidth"), 375);
    // The four lists of Saved find room on the narrowest phone.
    const small = await open(theo, "/saved/hidden", { width: 320 });
    assert(await small.evaluate("(({ clientWidth, scrollWidth }) => scrollWidth <= clientWidth)(document.querySelector('main nav.tabs'))"), "One of the four lists is out of sight.");
  });

  await step("a page is reported with what it says now, whatever the buyer writes afterwards, and blocking goes along", async () => {
    const reports = async () => (await db.query(`SELECT "evidenceContext", details FROM public."MessageReport" WHERE "buyerProfileId" = $1`, [kai.profileId])).rows;
    await desk.go(page(kai), { status: 200 });
    await desk.click("css=main button[aria-label=More]");
    await desk.click("Report");
    await desk.click("Something else");
    await desk.click("css=dialog[open] button[type=submit]");
    await desk.see("Say in a few words what is wrong.");
    await desk.fill("Say what is wrong", "The same words on three pages.");
    await desk.click("css=dialog[open] button[type=submit]");
    await desk.see("Reported. We'll look at it.");
    await desk.see("Invite Kai");
    await db.query(`UPDATE public."BuyerProfile" SET bio = 'Something new' WHERE id = $1`, [kai.profileId]);
    const [{ details, evidenceContext }] = await reports();
    assert.equal(details, "The same words on three pages.");
    assert.equal(evidenceContext.find(({ key }) => key === "budget").value, "$30,000,000 to $38,000,000");
    assert(!JSON.stringify(evidenceContext).includes("Something new"));
    await desk.go("/saved/viewed", { status: 200 });
    await desk.click(`css=[data-id="${kai.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Invite Kai");
    await desk.click("css=dialog[open] button[aria-label=More]");
    await desk.click("Report");
    await desk.click("Not a real buyer, or a scam");
    await desk.click("Block Kai too");
    await desk.click("css=dialog[open]:last-of-type button[type=submit]");
    await desk.see("Reported and blocked. We'll look at it.");
    await desk.at("/saved/viewed");
    assert(!(await listed(desk)).includes(kai.profileId), "A blocked buyer still stands on the list.");
    assert.equal((await reports()).length, 1);
  });

  await step("whoever stops looking says only that, and stays readable while something is open", async () => {
    await Promise.all([set(omar, "PAUSED"), set(sven, "PAUSED")]);
    await desk.go("/saved", { status: 200 });
    await desk.click("2 aren't looking right now");
    await desk.see("Something is still open between you");
    await request(nora, page(sven), { expect: 404 });
    await desk.go(page(omar), { status: 200 });
    await desk.see("Not looking right now");
    await desk.see("Omar has until");
    await request(theo, page(omar), { expect: 404 });
    await Promise.all([set(omar, "ACTIVE"), set(sven, "ACTIVE")]);
  });

  let look;
  await step("a page counts as opened when somebody looks at it, not when a program or a link loads it", async () => {
    await request(theo, page(sven));
    assert.equal(await marked(theo, sven), undefined);
    look = await open(theo, page(sven));
    await stored(theo, sven, "lastViewedAt");
  });

  await step("blocking asks first, and then neither of the two finds the other", async () => {
    await desk.go("/saved", { status: 200 });
    await desk.click(`css=[data-id="${maya.profileId}"] a[href^="/buyers/"]`);
    await desk.see("Only you can see this");
    await desk.click("css=dialog[open] button[aria-label=More]");
    await desk.click("Block Maya");
    await desk.see("Block Maya?");
    await desk.click("Block");
    await desk.at("/saved");
    await desk.see("2 buyers");
    assert(!(await listed(desk)).includes(maya.profileId), "Somebody who was blocked is still on the list.");
    // Whoever blocked them reads that, and nothing about them.
    const own = await request(nora, page(maya), { expect: 200 });
    assert(own.text.includes("You blocked this buyer") && !own.text.includes("Maya"), "The page of somebody this seller blocked.");
    // The other way round, while the seller has the page open.
    const { inviteId } = await cast.invite(theo, sven);
    await look.hear("Waiting for a reply");
    await db.query(`INSERT INTO public."UserBlock" ("blockerUserId", "blockedUserId") VALUES ($1, $3), ($2, $3)`, [sven.id, omar.id, theo.id]);
    await end(sven, inviteId, "BLOCKED");
    await look.hear("This buyer isn't available");
    // A block, a pause and a buyer who never existed read alike.
    const answers = [];
    for (const id of [omar.profileId, NOBODY]) {
      await look.go(`/buyers/${id}`);
      await look.see("This buyer isn't available");
      answers.push([await look.text(), await look.evaluate("document.title")]);
    }
    assert.deepEqual(answers[0], answers[1]);
    const [{ text }] = await Promise.all([
      request(theo, `/saved/compare?ids=${omar.profileId},${NOBODY}`, { expect: 200 }),
      mark(theo, omar, { mark: "SAVED" }, 404), mark(theo, omar, { viewed: true }, 404),
      ...["current", "similar"].map((part) => request(theo, `/buyers/${omar.profileId}/${part}`, { expect: 404 })),
    ]);
    assert(text.includes("Nobody to compare") && !text.includes("Omar"), "The comparison shows somebody who blocked this seller.");
    assert.equal(await marked(theo, omar), undefined);
  });

  await step("nobody else opens a buyer, and sellers get no more than they may know", async () => {
    const { text } = await request(theo, page(maya));
    for (const secret of [maya.id, maya.email, "Reed"]) assert(!text.includes(secret), `A buyer's page contains ${secret}.`);
    const parts = ["current", "similar"].map((part) => `${page(sven)}/${part}`);
    await Promise.all([
      ...[page(sven), page(maya), "/saved", "/saved/hidden", `/saved/compare?ids=${sven.profileId}`].map((address) => request(maya, address, { expect: 404 })),
      ...[page(maya), ...parts].map((address) => request(null, address, { expect: 307 })),
      ...[maya, pending].flatMap((who) => [mark(who, sven, { mark: "SAVED" }, 404), ...parts.map((address) => request(who, address, { expect: 404 }))]),
      mark(null, maya, { mark: "SAVED" }, [303, 307, 401]),
      // Not approved yet: why, and nothing about anybody.
      ...[page(sven), `/buyers/${NOBODY}`].map(async (address) => {
        const answer = await request(pending, address, { expect: 404 });
        assert.match(answer.text, /You can(?:'|&#x27;)t open buyers right now/);
        assert(!answer.text.includes("Sven"), "A seller who is not approved reads a buyer's name.");
      }),
      // Made-up requests.
      mark(theo, sven, { note: "x".repeat(501) }, 400), mark(theo, sven, { mark: "EVERYTHING" }, 400), mark(theo, { profileId: NOBODY }, { note: "Hello" }, 404),
    ]);
  });
}

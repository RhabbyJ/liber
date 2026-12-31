import { setTimeout as sleep } from "node:timers/promises";

export const title = "Search";

/** Small towns with nobody else's buyers in them. The walk takes the first one that is empty. */
const TOWNS = [
  { at: [34.1259, -117.7762], name: "La Verne", slug: "la-verne", zip: "91750" }, { at: [33.8999, -118.0073], name: "La Mirada", slug: "la-mirada", zip: "90638" },
  { at: [34.0324, -117.8579], name: "Walnut", slug: "walnut", zip: "91789" }, { at: [33.7912, -118.3184], name: "Lomita", slug: "lomita", zip: "90717" },
  { at: [34.1681, -118.0489], name: "Sierra Madre", slug: "sierra-madre", zip: "91024" }, { at: [34.1564, -117.951], name: "Duarte", slug: "duarte", zip: "91010" },
];

/** A seller finds the buyers for a home: by place, by filter, by the home itself, on the map and in the list. Then who sees less. */
export default async function walk({ assert, cast, clock, db, fine, id, open, request, step }) {
  // The street map comes from outside, and nothing here waits for it. A place nobody knows is a 404. The last one is advice of the development server.
  fine(/mapbox/i, /404 \(Not Found\).*api\/search\/place/, /Largest Contentful Paint/);
  const town = await emptyTown(request);
  const wants = { areas: [town.slug] };
  const [rosa, hugo, iris, nora, theo, pending] = await Promise.all([
    cast.buyer("Rosa Quill", { ...wants, bio: "A lemon tree would be lovely.", budget: [900_000, 1_237_000] }),
    cast.buyer("Hugo Pine", { ...wants, budget: [800_000, 1_050_000] }),
    cast.buyer("Iris Lund", { ...wants, beds: 5, budget: [1_000_000, 2_000_000] }),
    cast.seller("Nora Ellison", [{ at: town.at, city: town.name, price: 1_100_000, zip: town.zip }]), cast.seller("Theo Marsh", [{}]), cast.newcomer("SELLER", { access: "PENDING" }),
  ]);
  const here = `/?area=${town.slug}`;
  const home = nora.homeIds[0];
  const found = async (who, search = "") => (await request(who, `/api/search?area=${town.slug}${search}`)).json;
  const card = ({ profileId }) => `css=[data-id="${profileId}"] a[href^="/buyers/"]`;
  const box = "City, neighborhood, ZIP code or address";
  /** Waits until the page gives this answer. */
  const becomes = async (page, expression, wanted) => {
    let answer;
    for (let tries = 0; tries < 80; tries += 1) {
      answer = await page.evaluate(expression).catch(() => undefined); // a page on its way out answers nothing
      if (answer === wanted) return;
      await sleep(100);
    }
    assert.equal(answer, wanted, expression);
  };
  /** Whom the list shows, in no order. */
  const lists = (page, ...buyers) => becomes(page, `[...document.querySelectorAll("section[aria-label=Buyers] [data-id]")].map(({ dataset }) => dataset.id).sort().join()`, buyers.map(({ profileId }) => profileId).sort().join());
  /** Opens a buyer with the keyboard, for which no open menu is in the way. */
  const openWithKeys = async (page, buyer) => {
    await page.evaluate(`document.querySelector(${JSON.stringify(card(buyer).slice(4))}).focus()`);
    await page.press("Enter");
    await page.at(`/buyers/${buyer.profileId}`);
    await page.see("Your note");
  };
  /** A window of somebody who asked their device for less motion: nothing slides, so nothing has to stand still first. */
  const calm = async (who, address, { width, without } = {}) => {
    const page = await open(who, undefined, { width });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    if (without) await page.send("Network.setBlockedURLs", { urls: [without] });
    await page.go(address, { status: 200 });
    return page;
  };

  await step("without access: the demand is real, and nothing leads to a person or tells an exact figure", async () => {
    const secrets = [rosa.profileId, hugo.profileId, iris.profileId, "1237000", "1,237,000", "lemon tree", "Quill", "CONVENTIONAL"];
    for (const [who, others] of [[null, 3], [pending, 3], [hugo, 2]]) {
      const [answer, page] = await Promise.all([request(who, `/api/search?area=${town.slug}`), request(who, here)]);
      assert.equal(answer.json.cards, null);
      assert.equal(answer.json.previews.length, others);
      for (const secret of who === hugo ? secrets.filter((one) => one !== hugo.profileId) : secrets) for (const { text } of [answer, page]) assert(!text.includes(secret), `Somebody without access gets "${secret}".`);
    }
    const { json: all } = await request(null, "/api/search?page=3");
    assert.deepEqual([all.previews.length, all.page], [4, 1]);
    assert((await request(pending, here)).text.includes("Verify your home to see whole profiles and invite buyers."), "A seller without access is not told how the cards open.");
    // Another buyer learns what these people are to them, or what waits for them.
    assert((await request(hugo, "/")).text.includes("Homes stay private"), "A buyer is not told where homes come from.");
    const { inviteId } = await cast.invite(theo, hugo);
    const waits = (await request(hugo, "/")).text;
    assert(waits.includes("Reply to Theo by") && waits.includes(`/buyer/invites/${inviteId}`), "The reply that is due is not said on the map.");
    assert(!(await request(nora, "/")).text.includes("Homes stay private"));
    // No filter may tell what the cards keep to themselves.
    const totals = async (who, ...searches) => Promise.all(searches.map(async (search) => (await found(who, search)).total));
    assert.deepEqual(await totals(null, "&price=1237000", "&price=1238000", "&financing=CASH"), [2, 2, 3]);
    assert.deepEqual(await totals(nora, "&price=1237000", "&price=1238000", "&financing=CASH"), [2, 1, 0]);
  });

  const [guest, desk] = await Promise.all([calm(null, here, { width: 375 }), calm(nora, "/")]);
  await step("a guest reads what LiberDoor is, and a card opens the way in, which leads back to this search", async () => {
    await guest.see("People who want to buy, each with a profile. Sellers invite them privately.");
    await guest.see("Rosa Q.");
    await guest.see("Sign up to sell");
    await becomes(guest, `document.querySelectorAll('a[href^="/buyers/"], main select').length`, 0);
    await guest.click("css=main li a");
    await guest.at(`/signup?role=seller&next=${encodeURIComponent(here)}`);
    await guest.evaluate("history.back()");
    await guest.at(here);
    await guest.gone("Create account");
  });

  const pin = (count) => `${count} buyers want ${town.name}`;
  await step("a seller without access presses a buyer, in the list or in a pin, and reads what is missing and where to go", async () => {
    const needs = "Verify your home to see Rosa's whole profile";
    const newcomer = await calm(pending, here, { width: 375 });
    await newcomer.click("Rosa Q.");
    await newcomer.see(needs);
    await newcomer.press("Escape");
    await newcomer.gone(needs);
    await becomes(newcomer, "document.activeElement.textContent.startsWith('Rosa Q.')", true);
    await newcomer.click("Show map");
    await newcomer.click(pin(3));
    await newcomer.click("css=[data-pin-panel] li button");
    await newcomer.see("whole profile");
    await newcomer.click("Add my home");
    await newcomer.at("/seller/properties/new");
  });

  /** The buyers of a pin lie beside it, never on it. */
  const pinInSight = (page) => becomes(page, `(() => {
    const [pin, panel] = ["[data-map] [aria-expanded=true]", "[data-pin-panel]"].map((one) => document.querySelector(one).getBoundingClientRect());
    return pin.bottom <= panel.top || pin.top >= panel.bottom || pin.right <= panel.left || pin.left >= panel.right;
  })()`, true);
  await step("a town typed into the search box, and a reload shows the same", async () => {
    await desk.fill(box, town.name.slice(0, -1));
    // Her home there is not what she types.
    await becomes(desk, `document.querySelector("[role=option]")?.textContent.startsWith(${JSON.stringify(town.name)})`, true);
    await desk.click("css=[role=option]");
    await desk.at(here);
    await desk.see("3 buyers");
    await desk.evaluate("window.before = true");
    await desk.send("Page.reload");
    await becomes(desk, "window.before === undefined && document.querySelector('h1')?.textContent", `Home buyers in ${town.name}`);
    await desk.see("3 buyers");
    await desk.fill(box, "Atlantis");
    await desk.press("Enter");
    await desk.see("We don't know “Atlantis”.");
    await desk.at(here);
    await desk.press("Escape");
  });

  await step("an address that takes long to find does not pull away whoever has typed on or pressed a buyer", async () => {
    // The answer of the lookup, without asking anybody outside for it. A buyer's page takes longer still.
    await desk.evaluate(`(() => {
      const [ask, wait] = [window.fetch, (ms) => new Promise((next) => setTimeout(next, ms))];
      window.fetch = async (address, options) => {
        if (address === "/api/search/place") {
          await wait(900);
          return Response.json({ address: "200 N Grand Ave", area: { name: "Downtown Los Angeles", slug: "downtown-los-angeles" } });
        }
        if (String(address).includes("/buyers/")) await wait(1500);
        return ask(address, options);
      };
    })()`);
    const lookUp = async () => { await desk.fill(box, "200 N Grand Ave, Los Angeles"); await desk.press("Enter"); };
    await lookUp();
    await desk.fill(box, "Burb");
    await sleep(1_300);
    await desk.at(here);
    await becomes(desk, "document.activeElement.value", "Burb");
    await desk.press("Escape");
    await lookUp();
    await openWithKeys(desk, rosa);
    await desk.press("Escape");
    await desk.at(here);
  });

  await step("where somebody is names a place, and not telling is no dead end", async () => {
    await desk.go("/", { status: 200 });
    await desk.locate(null);
    await desk.click(box);
    await desk.click("Current location");
    await desk.see("Your browser doesn't share your location with LiberDoor.");
    await desk.locate([37.775, -122.419]);
    await desk.press("ArrowDown");
    await desk.press("Enter");
    await desk.see("You seem to be outside Los Angeles County.");
    await desk.locate(town.at);
    await desk.click("Current location");
    await desk.at(here);
    await desk.see("3 buyers");
    await becomes(desk, `document.querySelector("[role=combobox]").value`, town.name);
  });

  await step("the pin holds everybody the list holds, page by page, and the keyboard comes back to it", async () => {
    // Its name stands beside the number, and the panel turns pages as if 30 wanted this town.
    await desk.evaluate(`(() => {
      const ask = window.fetch;
      window.fetch = async (address, options) => {
        const answer = await ask(address, options);
        if (!String(address).includes("at=")) return answer;
        const body = await answer.json(), page = new URL(address, location.origin).searchParams.get("page") === "2" ? 2 : 1;
        return Response.json({ ...body, cards: page === 2 ? body.cards.slice(1) : body.cards, fits: page === 2 ? 2 : 3, page, total: 30 });
      };
    })()`);
    await becomes(desk, `[...document.querySelectorAll("[data-map] [data-side]")].some((name) => name.textContent === ${JSON.stringify(town.name)})`, true);
    await desk.click(pin(3));
    await becomes(desk, "document.querySelectorAll('[data-pin-panel] a[href^=\"/buyers/\"]').length", 3);
    await pinInSight(desk);
    await desk.see("1 to 24 of 30");
    await desk.click("Next buyers");
    await desk.see("25 to 30 of 30");
    await becomes(desk, "[document.querySelectorAll('[data-pin-panel] li').length, document.activeElement.matches('[data-pin-panel]')].join()", "2,true");
    await desk.press("Escape");
    await becomes(desk, "document.activeElement.getAttribute('aria-label')", pin(3));
  });

  await step("filters count at once, say who misses by how much, and go one by one or all together", async () => {
    await desk.click("Price");
    await desk.fill("Home price", "1100000", { nth: 1 }); // the first one is the slider
    await desk.see("See 2 buyers");
    await desk.press("Enter");
    await becomes(desk, "document.querySelector(':popover-open')", null);
    await desk.at(`${here}&price=1100000`);
    await desk.see("2 buyers fit");
    await desk.see("Each of them misses by one thing");
    await desk.see("$50,000 over their budget");
    await desk.click("Beds & baths");
    await desk.click("css=[popover] label:has(input[value='3'])");
    await desk.see("See 1 buyer");
    await desk.press("Escape");
    // Land has no bedrooms. They wait until it goes.
    await desk.click("Home type");
    await desk.click("Land");
    await desk.at(`${here}&price=1100000&type=land`);
    await desk.click("css=[popover] label:first-child");
    await desk.at(`${here}&price=1100000&beds=3`);
    await desk.press("Escape");
    await desk.click("Clear price");
    await desk.at(`${here}&beds=3`);
    await desk.see("2 buyers fit");
    await desk.click("Clear filters");
    await desk.at(here);
    await desk.see("3 buyers");
    await desk.evaluate("history.back()");
    await desk.at(`${here}&beds=3`);
    await desk.see("2 buyers fit");
    // Going back from an open menu closes it with the search it was opened in.
    await desk.click("More");
    await desk.fill("Lot", "1/4 acre");
    await desk.at(`${here}&beds=3&lot=10890`);
    await desk.evaluate("history.back()");
    await desk.at(`${here}&beds=3`);
    await becomes(desk, "document.querySelector(':popover-open')", null);
  });

  await step("a price typed a moment ago counts for whoever opens a buyer, and not for whoever goes back", async () => {
    await desk.go(here, { status: 200 });
    await desk.click("Price");
    await desk.fill("Home price", "1000000", { nth: 1 });
    await desk.click('css=section[aria-label=Buyers] [data-id] a[href^="/buyers/"]', { nth: 1 }); // beside the open panel
    await desk.at(/^\/buyers\//);
    await desk.see("Your note");
    await desk.evaluate("history.back()");
    await desk.at(`${here}&price=1000000`);
    await desk.click("Sort: Best match");
    await desk.click("Newest");
    await desk.at(`${here}&price=1000000&sort=new`);
    await desk.click("Price");
    await desk.fill("Home price", "950000", { nth: 1 });
    await desk.evaluate("history.back()");
    await sleep(900); // longer than a price waits
    await desk.at(`${here}&price=1000000`);
    await becomes(desk, "location.search.includes('sort')", false);
    await desk.evaluate("history.forward()");
    await becomes(desk, "location.search", `${here.slice(1)}&price=1000000&sort=new`);
  });

  await step("the seller's home does the asking, and a buyer opened from the list leads back to the same card", async () => {
    // Before she has chosen anything the map says that somebody fits it.
    await desk.go("/", { status: 200 });
    await desk.see(`1 buyer fits 100 Nora ${id} Street.`);
    await desk.click("See them");
    await desk.at(`/?home=${home}`);
    await desk.see("1 buyer fits");
    await desk.go(here, { status: 200 });
    await desk.fill(box, "100 Nora");
    await desk.see("Your home");
    await desk.press("ArrowDown");
    await desk.press("Enter");
    await desk.at(`/?home=${home}`);
    await desk.see("Fits every wish");
    // The map shows the home and whoever fits it.
    await becomes(desk, `[...document.querySelectorAll("[data-map] button[aria-label]")].some((one) => one.innerText && one.ariaLabel === "1 buyer wants ${town.name}")`, true);
    await desk.click(card(rosa));
    await desk.at(`/buyers/${rosa.profileId}?home=${home}`);
    await desk.see("Your note");
    await desk.press("Escape");
    await desk.at(`/?home=${home}`);
    await desk.gone("Your note");
    await becomes(desk, "document.activeElement.closest('[data-id]')?.dataset.id", rosa.profileId);
    // Whoever turns the page is at the end of a long list, and Back leads there again. Here a low window and an answer about 30 buyers make it long.
    await desk.evaluate(`(() => {
      const ask = window.fetch;
      window.fetch = async (address, options) => {
        const body = await (await ask(address, options)).json();
        return Response.json({ ...body, page: String(address).includes("page=2") ? 2 : 1, total: 30 });
      };
    })()`);
    await desk.size(1440, 420);
    await desk.click("Sort: Best match");
    await desk.click("Newest");
    await desk.see("30 buyers fit");
    await desk.click("Next");
    await desk.at(`/?home=${home}&sort=new&page=2`);
    await becomes(desk, "document.querySelector('section[aria-label=Buyers]').scrollTop", 0);
    await desk.evaluate("history.back()");
    await becomes(desk, "document.querySelector('section[aria-label=Buyers]').scrollTop > 100", true);
    await desk.size(1440);
    // Somebody else's home answers nothing, not even that it exists.
    const { json, text } = await request(theo, `/api/search?home=${home}`);
    assert.deepEqual(json.gone, ["home"]);
    assert(!text.includes(`Nora ${id} Street`), "Another seller reads the address of a home.");
  });

  await step("the map is as it was left, without whom she has invited if she says so, and pressed again it begins anew", async () => {
    const tab = (address) => `css=nav[aria-label=Main] a[href='${address}']`;
    await cast.invite(nora, iris, { hoursAgo: 49 }); // nobody answered
    await desk.go(`/?home=${home}&beds=5`, { status: 200 });
    await lists(desk, hugo, iris, rosa);
    await desk.see("2 buyers fit, 1 already invited");
    await desk.click("More");
    await desk.click("Not invited yet");
    await desk.press("Escape");
    await desk.at(`/?home=${home}&beds=5&invited=no`);
    await lists(desk, hugo, rosa);
    await desk.click(tab("/saved"));
    await desk.at("/saved");
    await desk.click(tab(`/?home=${home}&beds=5&invited=no`));
    await desk.at(`/?home=${home}&beds=5&invited=no`);
    await lists(desk, hugo, rosa);
    await desk.click(tab("/"));
    await desk.at("/");
  });

  await step("hidden and blocked buyers leave the list, the number and the pin", async () => {
    await desk.go(here, { status: 200 });
    await desk.click("More about Hugo");
    await desk.click("Hide");
    await desk.see("2 buyers");
    await desk.click("Undo");
    await desk.see("3 buyers");
    await desk.click("More about Hugo");
    await desk.click("Hide");
    await lists(desk, iris, rosa);
    // She shows him again on her phone, ten seconds later.
    const showAgain = () => db.query(`UPDATE public."SellerBuyerMark" SET "hiddenAt" = NULL, "updatedAt" = "updatedAt" + interval '10 seconds' WHERE "sellerId" = $1 AND "buyerProfileId" = $2 AND "hiddenAt" IS NOT NULL`, [nora.id, hugo.profileId]);
    for (let tries = 0; !(await showAgain()).rowCount; tries += 1) { assert(tries < 50, "Hugo was never hidden."); await sleep(100); }
    await db.query(`INSERT INTO public."UserBlock" ("blockerUserId", "blockedUserId") VALUES ($1, $2)`, [iris.id, nora.id]);
    // This tab comes to the front again two minutes later.
    await desk.evaluate(`(() => { const now = Date.now; Date.now = () => now.call(Date) + 120_000; document.dispatchEvent(new Event("visibilitychange")); })()`);
    await lists(desk, hugo, rosa);
    await desk.see("2 buyers");
    await desk.click(pin(2));
    await becomes(desk, "document.querySelectorAll('[data-pin-panel] li').length", 2);
    await desk.press("Escape");
    const [hers, his] = await Promise.all([found(nora), found(theo)]);
    assert.deepEqual([hers.total, his.total], [2, 3]);
    assert(!JSON.stringify(hers).includes(iris.profileId), "A buyer who blocked the seller is still there.");
    assert.deepEqual([hers, his].map(({ pins }) => pins.find(({ areas }) => areas.includes(town.slug)).count), [2, 3]);
  });

  let nils;
  await step("a saved search tells about every new buyer once, and belongs to one seller", async () => {
    await desk.go(`${here}&beds=3`, { status: 200 });
    await desk.click("Save search");
    await becomes(desk, "document.querySelector('dialog[open] input[name=name]').value", `${town.name}, 3 bd`);
    await desk.click("Instant");
    await desk.click("css=dialog[open] button[type=submit]");
    await desk.see("Search saved");
    await desk.go(`/?beds=3&area=${town.slug}`, { status: 200 }); // written in another order it is the same search
    await becomes(desk, "[...document.querySelectorAll('[role=search] button')].some((one) => one.textContent === 'Saved')", true);
    await desk.go("/saved/searches", { status: 200 }); // an open map would show the new buyer by itself, and then he is not new to her
    const waited = () => db.query(`UPDATE public."SavedSearch" SET "checkedAt" = timezone('utc', now()) - interval '20 minutes' WHERE "userId" = $1`, [nora.id]);
    const told = async () => (await db.query(`SELECT title FROM public."Notification" WHERE "userId" = $1 AND type = 'SEARCH_ALERT'`, [nora.id])).rows.map((row) => row.title);
    await db.query(`UPDATE public."SavedSearch" SET "viewedAt" = timezone('utc', now()) - interval '20 minutes' WHERE "userId" = $1`, [nora.id]);
    nils = await cast.buyer("Nils Frost", { ...wants, hoursAgo: 0 });
    for (let look = 0; look < 2; look += 1) {
      await waited();
      await clock("Tell sellers about new buyers");
      assert.deepEqual(await told(), ["1 new buyer matches your search"]);
    }
    await desk.hear("1 new · Instant alerts");
    await desk.click(`${town.name}, 3 bd`);
    await desk.at(`${here}&beds=3&sort=changed`);
    await becomes(desk, "document.querySelector('main [data-id]').dataset.id", nils.profileId);
    const { text } = await request(theo, "/saved/searches");
    assert(!text.includes(`${town.name}, 3 bd`), "Another seller sees the saved search.");
    // The server writes it down once its answer is out.
    const opened = async () => (await db.query(`SELECT "viewedAt" > timezone('utc', now()) - interval '10 minutes' AS now FROM public."SavedSearch" WHERE "userId" = $1`, [nora.id])).rows[0].now;
    await becomes({ evaluate: opened }, "The search counts as opened", true);
    await desk.evaluate("history.back()");
    await desk.see("Instant alerts");
    await desk.gone("1 new");
    await desk.click(`Edit ${town.name}, 3 bd`);
    await desk.click("Delete");
    await desk.see("No saved searches yet");
    await desk.click("Undo");
    await desk.see("Instant alerts");
  });

  const [phone, dark] = await Promise.all([calm(nora, here, { width: 375 }), calm(theo, "/", { without: "*://api.mapbox.com/*" })]);
  await step("on a phone: list or map, each with one title, and filters in a sheet", async () => {
    const oneTitle = () => becomes(phone, `[...document.querySelectorAll("h1")].filter((one) => getComputedStyle(one).visibility === "visible").length`, 1);
    await phone.see("3 buyers");
    await oneTitle();
    await phone.click("Show map");
    await phone.at(`${here}&view=map`);
    await oneTitle();
    await phone.click(pin(3));
    await becomes(phone, "document.querySelectorAll('[data-pin-panel] li').length", 3);
    await pinInSight(phone);
    await phone.press("Escape");
    await phone.click("Show list");
    await phone.at(here);
    await phone.click("Price");
    await phone.fill("Home price", "2500000", { nth: 1 });
    await phone.see("See 0 buyers");
    await phone.press("Enter");
    await phone.see("No buyers fit yet");
    // Who wants the place all the same stands below, each with what misses.
    await phone.see(`Buyers who want ${town.name}`);
    await lists(phone, hugo, nils, rosa);
    await phone.see("$1,263,000 over their budget");
    // Keeping this search takes a while, and whoever has gone on to the search box meanwhile stays there.
    await phone.evaluate(`(() => {
      const ask = window.fetch;
      window.fetch = async (address, options) => {
        if (options?.method === "POST") await new Promise((next) => setTimeout(next, 1500));
        return ask(address, options);
      };
    })()`);
    await phone.click("Tell me about new buyers");
    await phone.fill(box, "Burb");
    await phone.see("We'll tell you about new buyers.");
    await becomes(phone, "document.activeElement.value", "Burb");
    await phone.press("Escape");
    await phone.click("Show 3 buyers who pay up to $1.25M");
    await phone.see("3 buyers");
  });

  await step("without the street map every number stays, on a map of the county that opens them just the same", async () => {
    await dark.see("The street map could not load");
    await dark.fill(box, town.name);
    await dark.press("Enter");
    await dark.at(here);
    await dark.click(pin(4));
    await becomes(dark, "document.querySelectorAll('[data-pin-panel] li').length", 4);
    await dark.press("Escape");
    // Whoever moves the map and presses a buyer at once comes back to the piece they had moved it to.
    const [x, y] = await dark.evaluate(`(() => { const { height, left, top, width } = document.querySelector("[data-map]").getBoundingClientRect(); return [left + width / 3, top + height / 3]; })()`);
    await dark.send("Input.dispatchMouseEvent", { deltaX: 0, deltaY: -300, type: "mouseWheel", x, y });
    await openWithKeys(dark, rosa);
    await dark.evaluate("history.back()");
    await becomes(dark, "location.pathname + (new URLSearchParams(location.search).has('map') ? ' and a piece of the map' : '')", "/ and a piece of the map");
  });
}

async function emptyTown(request) {
  for (const town of TOWNS) if (!(await request(null, `/api/search?area=${town.slug}&list=1`)).json.total) return town;
  throw new Error("There are buyers in every small town of this walk. Pause them: they are left from runs that broke off.");
}

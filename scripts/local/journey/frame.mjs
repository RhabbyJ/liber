import { setTimeout as sleep } from "node:timers/promises";
import { BUILT } from "../stack.mjs";

export const title = "Frame";

/** What every page shares: who may open it, the navigation, and a layout that fits. */
export default async function walk({ assert, cast, db, fine, open, request, step }) {
  const [buyer, newBuyer, seller, pending, admin] = await Promise.all([
    cast.buyer(), cast.newcomer("BUYER"), cast.seller(), cast.newcomer("SELLER", { access: "PENDING" }), cast.admin(),
  ]);

  await step("private pages send a guest to the login and back", async () => {
    fine(/404 \(Not Found\).*no-such-page/);
    const page = await open(null);
    for (const path of ["/messages", "/buyer/profile", "/seller/properties", "/admin", "/saved", "/notifications"]) {
      const { headers } = await request(null, path, { expect: 307 });
      assert.equal(headers.get("location")?.replace(/^https?:\/\/[^/]+/, ""), `/login?next=${encodeURIComponent(path)}`);
    }
    await page.go("/no-such-page", { status: 404 });
  });

  const PAGES = [
    [buyer, "/", "/buyer/profile", "/buyer/badges", "/buyer/invites", "/messages", "/notifications"],
    [newBuyer, "/", "/buyer/profile", "/buyer/invites"],
    [seller, "/", "/saved", "/seller/properties", "/seller/properties/new", "/seller/invites", `/buyers/${buyer.profileId}`, "/messages"],
    [pending, "/", "/seller/properties", "/seller/invites"],
    [admin, "/", "/admin"],
  ];
  await step("every main page opens for its people, has a name and fits the window", async () => {
    await Promise.all(PAGES.map(async ([who, ...paths], index) => {
      const page = await open(who, undefined, { width: index % 2 ? 375 : 1440 });
      const edges = new Set();
      for (const path of paths) {
        // Nothing may move when the scripts arrive. The development server draws a page only with them now and then: when somebody has just saved a file.
        await page.go(path, { early: BUILT ? page.drawn : undefined, status: 200 });
        if (BUILT) assert.deepEqual(await page.moves(), [], `${path} moves for ${who.name}.`);
        const wide = await page.evaluate("document.documentElement.scrollWidth - innerWidth");
        assert(wide <= 0, `${path} is ${wide} px wider than the window for ${who.name}.`);
        if (path !== "/") assert.match(await page.evaluate("document.title"), /. · LiberDoor$/, `${path} has no title of its own.`);
        // The title, or the white card it stands in.
        edges.add(await page.evaluate("(() => { const title = document.querySelector('.page h1'); return Math.round((title?.closest('.section') ?? title)?.getBoundingClientRect().left ?? 0); })()"));
      }
      edges.delete(0); // the map and the messages fill the window
      assert(edges.size < 2, `The title jumps between ${[...edges].join(", ")} px from page to page for ${who.name}.`);
    }));
  });

  await step("a page rests while its last scripts are on the way", async () => {
    if (!BUILT) return;
    const page = await open(buyer, "/notifications");
    await page.send("Performance.enable");
    const worked = async () => (await page.send("Performance.getMetrics")).metrics.find(({ name }) => name === "TaskDuration").value;
    // Most scripts are here from the page before, those of this page are held back. React has drawn without end then.
    await page.go("/buyer/badges", { early: async () => {
      await page.drawn();
      // The quietest of three seconds: when the computer is busy with something else, that counts here too.
      let least = 1;
      for (let tries = 0; tries < 3 && least >= 0.5; tries += 1) {
        const before = await worked();
        await sleep(1_000);
        least = Math.min(least, await worked() - before);
      }
      assert(least < 0.5, `The page kept the computer busy for ${Math.round(least * 100)} % of every second.`);
    } });
  });

  await step("a page changes its own address with one request", async () => {
    const page = await open(seller, "/saved");
    const answer = await page.evaluate(`(async () => {
      window.stayed = true;
      window.next.router.push("/saved?sort=budget");
      for (let tries = 0; tries < 100 && !location.search; tries += 1) await new Promise((done) => setTimeout(done, 100));
      const asked = () => performance.getEntriesByType("resource").filter(({ name }) => name.includes("/saved?sort=budget")).length;
      // The address changes with the beginning of the answer. The browser counts a request at its end.
      for (let tries = 0; tries < 100 && !asked(); tries += 1) await new Promise((done) => setTimeout(done, 100));
      await new Promise((done) => setTimeout(done, 500));
      return { asked: asked(), search: location.search, stayed: window.stayed === true };
    })()`);
    assert.deepEqual(answer, { asked: 1, search: "?sort=budget", stayed: true });
  });

  await step("a lost connection takes no page away", async () => {
    fine(/ERR_INTERNET_DISCONNECTED/);
    const page = await open(seller, "/seller/properties");
    const connect = (on) => page.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline: !on, uploadThroughput: -1 });
    await page.evaluate("window.stayed = true");
    await connect(false);
    // As pages do by themselves when a phone wakes up.
    await page.evaluate("window.next.router.refresh()");
    await page.see("You're offline");
    await connect(true);
    await page.gone("You're offline");
    await connect(false);
    await page.click("Invites");
    await page.see("You're offline");
    await connect(true);
    await page.at("/seller/invites");
    assert(await page.evaluate("window.stayed === true"), "The page was loaded anew.");
  });

  await step("what the live connection lost shows up all the same", async () => {
    fine(/ERR_BLOCKED_BY_CLIENT.*realtime-token/);
    const page = await open(buyer);
    await page.send("Network.setBlockedURLs", { urls: ["*/api/realtime-token*"] });
    await page.go("/buyer/invites");
    await page.see("No invites yet");
    await page.settle();
    await cast.invite(seller, buyer);
    // The counts are read when somebody comes back to the window, and tell the page that something is new.
    await page.evaluate("window.dispatchEvent(new Event('focus'))");
    await page.see("Sasha S.", { seconds: 8 });
  });

  const newest = await cast.buyer("Bennie Buyer");
  await step("a form over a page stays until it has its answer, however often somebody presses Escape", async () => {
    const status = (to) => db.query(`UPDATE public."BuyerProfile" SET status = $2 WHERE id = $1`, [newest.profileId, to]);
    const delay = (latency) => page.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency, offline: false, uploadThroughput: -1 });
    const form = `/seller/invite/${newest.profileId}`;
    const page = await open(seller, `/buyers/${newest.profileId}`);
    await page.click("Invite Bennie");
    await page.at(form);
    await page.see("Send invite");
    await page.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline: true, uploadThroughput: -1 });
    await page.click("Send invite");
    await page.see("Try again when you're connected.");
    await delay(0);
    await page.gone("Try again when you're connected.");
    await status("PAUSED");
    await delay(800);
    await page.click("Send invite");
    for (let times = 0; times < 4; times += 1) await page.press("Escape");
    await page.see("Nothing was sent");
    await page.settle();
    // On top of everything, and not only on the page.
    assert(await page.evaluate("document.querySelector('dialog:modal') !== null"), "The form was closed while it was being sent.");
    await delay(0);
    await status("ACTIVE");
    await page.press("Escape");
    await page.at(`/buyers/${newest.profileId}`);
  });

  await step("a double click opens a menu, a question and a page over the page, and leaves them open", async () => {
    const page = await open(seller, `/buyers/${newest.profileId}`);
    const count = (what) => page.evaluate(`document.querySelectorAll(${JSON.stringify(what)}).length`);
    await page.click("css=main button[aria-label=More]", { twice: true });
    await page.see("Hide from my results");
    await page.click("Block Bennie", { twice: true });
    await page.see("Block Bennie?");
    await sleep(700);
    assert.equal(await count("dialog[open]"), 1, "The question is gone again.");
    await page.press("Escape");
    await page.click("Invite Bennie", { twice: true });
    await page.at(`/seller/invite/${newest.profileId}`);
    await page.see("Send invite");
    await sleep(700);
    await page.at(`/seller/invite/${newest.profileId}`);
    // One step back, not two.
    await page.evaluate("history.back(); null");
    await page.at(`/buyers/${newest.profileId}`);
  });

  await step("what closes fades as a picture that is in nobody's way", async () => {
    const page = await open(seller, `/buyers/${newest.profileId}`);
    const cancel = `(async () => {
      [...document.querySelectorAll("dialog[open] button")].find(({ innerText }) => innerText === "Cancel").click();
      const frame = () => new Promise(requestAnimationFrame);
      await frame();
      await frame();
      const picture = document.querySelector(".leaving > .dialog");
      const box = picture?.getBoundingClientRect();
      return {
        covers: picture?.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) ?? "nothing there",
        focus: document.activeElement.ariaLabel, open: document.querySelectorAll("dialog[open]").length,
      };
    })()`;
    const ask = async () => {
      await page.click("css=main button[aria-label=More]");
      await page.click("Block Bennie");
      await page.see("Block Bennie?");
    };
    await ask();
    assert.deepEqual(await page.evaluate(cancel), { covers: false, focus: "More", open: 0 });
    await sleep(600);
    assert.equal(await page.evaluate("document.querySelectorAll('.leaving').length"), 0, "The picture is still there.");
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await ask();
    assert.deepEqual(await page.evaluate(cancel), { covers: "nothing there", focus: "More", open: 0 });
  });

  await step("Back takes the panel of the bell away with its page", async () => {
    const page = await open(seller, "/saved");
    await page.click("Homes");
    await page.at("/seller/properties");
    await page.click("css=.shell-bar [aria-label^=Notifications]");
    const panels = "[...document.querySelectorAll('.shell-panel')].filter((panel) => panel.checkVisibility()).length";
    await sleep(300);
    assert.equal(await page.evaluate(panels), 1, "The panel has not opened.");
    await page.evaluate("history.back()");
    await page.at("/saved");
    await sleep(300);
    assert.equal(await page.evaluate(panels), 0, "The panel lies over another page.");
  });

  await step("the keyboard skips from the map to the list and back", async () => {
    const page = await open(seller, "/");
    const jump = async (words) => {
      await page.press("Tab");
      assert.equal(await page.evaluate("document.activeElement.innerText"), words);
      await page.press("Enter");
      await sleep(100);
    };
    await jump("Skip to content");
    await jump("Skip to map");
    await jump("Back to list");
    assert.match(await page.evaluate("document.activeElement.innerText"), /^Home buyers in/);
  });

  await step("on a phone what a page asks for stands where the tabs were, and a finger pulls a sheet down", async () => {
    const phone = await open(seller, `/buyers/${newest.profileId}`, { width: 375 });
    await phone.see("Invite Bennie");
    const isShown = (what) => phone.evaluate(`document.querySelector(${JSON.stringify(what)}).checkVisibility()`);
    assert.equal(await isShown(".action-bar"), true);
    assert.equal(await isShown(".shell-nav"), false, "Two bars stand on top of each other at the bottom.");
    await phone.evaluate("scrollTo(0, 400)");
    await phone.settle();
    assert.deepEqual(await phone.evaluate("['.shell-bar', '.detail-bar'].map((bar) => Math.max(0, Math.round(document.querySelector(bar).getBoundingClientRect().bottom)) > 0)"), [false, true], "Two bars stay at the top.");

    await phone.go("/", { status: 200 });
    assert.equal(await isShown(".shell-nav"), true);
    await phone.click("Price");
    await phone.settle(0.3);
    const { x, y } = await phone.evaluate("(({ left, top }) => ({ x: left + 120, y: top + 24 }))(document.querySelector('dialog[open]').getBoundingClientRect())");
    const touch = (type, ...touchPoints) => phone.send("Input.dispatchTouchEvent", { touchPoints, type });
    await touch("touchStart", { x, y });
    for (let moved = 40; moved <= 280; moved += 40) await touch("touchMove", { x, y: y + moved });
    await touch("touchEnd");
    await sleep(300);
    assert.deepEqual(await phone.evaluate("[document.querySelectorAll('dialog[open]').length, document.activeElement.innerText]"), [0, "Price"]);
  });

  await step("what somebody types or presses before the scripts are there counts", async () => {
    const edda = await cast.buyer("Edda Early");
    const { conversationId } = await cast.invite(seller, edda, { answered: true });
    const chat = `/messages/${conversationId}`;
    const page = await open(edda, undefined, { width: 375 });
    await page.go(chat, { early: async () => {
      await page.fill("Message to Sasha", "Faster than the page.", { early: true });
      await page.click("Send", { early: true });
    } });
    await page.see("Faster than the page.");
    assert.equal(await page.url(), chat, "The words stand in the address.");
    const { rows: [{ times }] } = await db.query(`SELECT count(*)::int AS times FROM public."Message" WHERE "conversationId" = $1 AND body = 'Faster than the page.'`, [conversationId]);
    assert.equal(times, 1);

    await page.click("Add a tour, a letter or a quick reply");
    await sleep(400);
    await page.click("Write a letter of intent");
    await page.see("What price do you propose?");
    const letter = await page.url();
    await page.go(letter, { early: async () => {
      await page.fill("Price", "1.05m", { early: true });
      await page.click("No", { early: true });
      await page.click("Continue", { early: true });
    } });
    await page.see("How will you pay?");
    assert.equal(await page.url(), `${letter}?step=payment`, "The answers of the letter stand in the address.");

    const isOn = "document.querySelector('[role=switch]').checked";
    await page.go("/account", { early: () => page.click("css=[role=switch]", { early: true }) });
    await page.see("Saved");
    await page.go("/account");
    assert.equal(await page.evaluate(isOn), false, "The switch says something else than what is saved.");

    const guest = await open(null);
    await guest.go("/login", { early: () => guest.fill("Email", "edda@gmial.com", { early: true }) });
    await guest.see("edda@gmail.com");
  });

  await step("nobody opens the pages of another role", async () => {
    for (const path of ["/admin", "/seller/properties"]) await request(buyer, path, { expect: [307, 404] });
    for (const path of ["/admin", "/buyer/profile"]) await request(seller, path, { expect: [307, 404] });
  });
}

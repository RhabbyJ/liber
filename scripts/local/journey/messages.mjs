import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { addTour } from "../people.mjs";

export const title = "Messages";

const NOBODY = "00000000-0000-4000-8000-000000000001";
/** What a browser does that translates the page: a <font> takes the place of every text, and of each one that comes later. */
const TRANSLATE = `(() => {
  const all = () => {
    const [texts, walker] = [[], document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)];
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest("font, script, style, svg, textarea")) texts.push(walker.currentNode);
    for (const text of texts) text.replaceWith(Object.assign(document.createElement("font"), { textContent: text.nodeValue }));
  };
  all();
  new MutationObserver(all).observe(document.body, { characterData: true, childList: true, subtree: true });
})()`;

/**
 * Two people talk in two windows at once, lose the connection, agree on a tour and move it, and part ways. Another buyer of
 * the same seller gets into nothing of it, and neither of the two buyers learns anything about the other.
 */
export default async function walk({ assert, cast, clock, db, fine, open, request, step }) {
  // Advice of the development server about the first photo in view.
  fine(/Largest Contentful Paint/);
  const [buyer, other, seller] = await Promise.all([cast.buyer("Maya Reed"), cast.buyer("Omar Ruiz"), cast.seller("Nora Ellison", [{}, {}, {}])]);
  const [talk, quiet, unwanted] = await Promise.all([
    cast.invite(seller, buyer), cast.invite(seller, other, { answered: true, home: 1 }), cast.invite(seller, buyer, { home: 2 }),
  ]);
  // More than a chat loads at once, with one word that is only at the beginning.
  await db.query(`INSERT INTO public."Message" ("conversationId", "senderUserId", kind, body, "clientMessageId", "createdAt")
    SELECT $1, $2, 'FREE_TEXT', CASE n WHEN 5 THEN 'The apricot tree stays, of course.' ELSE 'Line ' || n END, gen_random_uuid(), timezone('utc', now()) - make_interval(mins => 91 - n)
    FROM generate_series(1, 90) n ORDER BY n`, [quiet.conversationId, seller.id]);
  const path = (id, rest = "") => `/api/conversations/${id}${rest}`;
  const read = async (who, id) => (await request(who, path(id))).json;
  const say = (who, id, body, expect) => request(who, path(id, "/messages"), { body: { body, clientMessageId: randomUUID() }, expect });
  const row = (id) => `css=nav[aria-label=Chats] a[href="/messages/${id}"]`;
  const connected = (page, on) => page.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline: !on, uploadThroughput: -1 });
  /** Tries again until it holds, because a browser tells the server a moment later. */
  const soon = async (check) => {
    for (let tries = 0; ; tries += 1) {
      try { return await check(); } catch (error) { if (tries === 40) throw error; }
      await sleep(150);
    }
  };
  /** While rows, messages and sheets slide to their place, a press on them does not count. */
  const still = () => sleep(400);
  const becomesTitle = (page, title) => soon(async () => assert.match(await page.evaluate("document.title"), title));
  const go = (page, address) => page.go(address, { status: 200 });
  const [phone, desk] = await Promise.all([open(buyer, undefined, { width: 375 }), open(seller)]);

  await step("the first answer accepts the invite, and the other window shows it by itself", async () => {
    // Its line in her bell is read with the chat, which says all that the page of the invite does.
    await db.query(`INSERT INTO public."Notification" (id, "userId", type, title, body, href, "eventKey") VALUES (gen_random_uuid()::text, $1, 'INVITE_RECEIVED', 'Nora E. invited you', '', $2, 'walk')`,
      [buyer.id, `/buyer/invites/${talk.inviteId}`]);
    await Promise.all([go(phone, "/messages"), go(desk, `/messages/${talk.conversationId}`)]);
    await desk.see("Waiting for Maya until");
    await phone.click(row(talk.conversationId));
    await phone.see("Your first message accepts the invite");
    await soon(async () => assert((await db.query(`SELECT "readAt" FROM public."Notification" WHERE "userId" = $1 AND "eventKey" = 'walk'`, [buyer.id])).rows[0].readAt, "The bell still counts the invite."));
    await phone.fill("Message to Nora", "Hi Nora, I'd love to see it.");
    await phone.click("Send");
    await phone.gone("Your first message accepts the invite");
    await desk.hear("Maya accepted the invite.");
    await desk.see("Hi Nora, I'd love to see it.");
    await desk.fill("Message to Maya", "Great.");
    await desk.press("Shift+Enter");
    await desk.send("Input.insertText", { text: "When?" });
    await desk.press("Enter");
    await phone.hear("Great.");
    assert.equal((await read(buyer, talk.conversationId)).lines.at(-1).text, "Great.\nWhen?");
    // A finger that rests on a message opens its menu.
    const touchPoints = [await phone.evaluate(`(({ x, y }) => ({ x: x + 20, y: y + 10 }))([...document.querySelectorAll("[data-key] p")].at(-1).getBoundingClientRect())`)];
    await phone.send("Input.dispatchTouchEvent", { touchPoints, type: "touchStart" });
    await phone.see("Copy text");
    await phone.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await phone.see("Copy text");
    await phone.press("Escape");
  });

  await step("nothing that was written gets lost, and nothing arrives twice", async () => {
    // The development server complains about its own lost connection too.
    fine(/ERR_INTERNET_DISCONNECTED|WebSocket|CLOSED writable stream/);
    await connected(phone, false);
    await phone.fill("Message to Nora", "Saturday would be best.");
    await phone.click("Send");
    await phone.see("You're offline");
    assert.match(await phone.text(), /Saturday would be best\.\s+Sending/);
    await connected(phone, true);
    await desk.hear("Saturday would be best.");
    await phone.gone("Sending");
    // Closed before it is sent, it goes out from the next page of LiberDoor, whichever that is.
    await connected(phone, false);
    await phone.fill("Message to Nora", "Before noon.");
    await phone.click("Send");
    await phone.fill("Message to Nora", "About the roof");
    await phone.send("Page.navigate", { url: "about:blank" });
    await connected(phone, true);
    await go(phone, "/buyer/invites");
    await desk.hear("Before noon.");
    await phone.click("Messages");
    await phone.see("Draft: About the roof");
    await phone.click(row(talk.conversationId));
    await soon(async () => assert.equal(await phone.evaluate("document.querySelector('textarea').value"), "About the roof"));
    await phone.click("Back to all chats");
    const { lines } = await read(seller, talk.conversationId);
    for (const once of ["Saturday would be best.", "Before noon."]) assert.equal(lines.filter(({ text }) => text === once).length, 1);
  });

  await step("what is new moves up and counts until it was seen, or again when somebody wants to come back to it", async () => {
    const unread = (count) => soon(async () => assert.equal((await read(seller, quiet.conversationId)).chat.unread, count));
    await say(other, quiet.conversationId, "Is it still available?");
    await desk.hear("Is it still available?");
    assert.equal(await desk.evaluate("document.querySelector('nav[aria-label=Chats] li a').getAttribute('href')"), `/messages/${quiet.conversationId}`);
    await unread(1);
    await desk.click("Unread");
    await desk.click(row(quiet.conversationId));
    await unread(0);
    await desk.click("Chat menu");
    await desk.click("Mark as unread");
    await desk.at("/messages");
    await unread(1);
    await still();
    await desk.click(row(quiet.conversationId));
    await unread(0);
    // On a slow line the number moves from the old title of the window to the new one, and never stands there twice.
    await go(desk, "/seller/properties");
    await desk.hear("Your homes");
    await say(other, quiet.conversationId, "And the roof?");
    await becomesTitle(desk, /^\(\d+\) /);
    await desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 300, offline: false, uploadThroughput: -1 });
    await desk.evaluate("void (window.titles = [], window.watch = setInterval(() => titles.push(document.title), 10))");
    await desk.click("css=nav[aria-label=Main] a[href='/seller/invites']");
    await desk.at("/seller/invites");
    await sleep(1_000);
    assert.deepEqual(await desk.evaluate("clearInterval(watch), [...new Set(titles)].filter((title) => /^\\(\\d+\\+?\\) ?(\\(|$)/.test(title))"), []);
    await desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline: false, uploadThroughput: -1 });
    await go(desk, `/messages/${quiet.conversationId}`);
    await unread(0);
    await desk.click("All");
  });

  await step("a message that was found opens in the middle of its chat", async () => {
    assert(!(await desk.text()).includes("apricot"));
    const says = (words) => soon(async () => assert(await desk.evaluate(`[...document.querySelectorAll("[aria-live=polite]")].some(({ textContent }) => textContent === ${JSON.stringify(words)})`), `Nobody hears "${words}".`));
    await desk.fill("Search people, homes and messages", "zeppelin");
    await says("Nothing found");
    await desk.fill("Search people, homes and messages", "apricot");
    await says("1 chat found");
    await still();
    await desk.click(row(quiet.conversationId));
    await soon(async () => assert(await desk.evaluate(`(() => {
      const [line, box] = [document.querySelector("[data-found]"), document.querySelector("[data-chat]")].map((part) => part?.getBoundingClientRect());
      return Boolean(line) && line.top > box.top && line.bottom < box.bottom;
    })()`)));
    assert((await desk.text()).includes("Line 6"));
    await desk.click("To the newest message");
    await desk.see("Line 90");
    // All these menus have one name, so each says to which message it belongs.
    assert(await desk.evaluate(`[...document.querySelectorAll("[data-message-menu]")].every((menu) => {
      const words = document.getElementById(menu.getAttribute("aria-describedby"))?.textContent;
      return Boolean(words) && menu.closest("[data-key]").textContent.includes(words);
    })`), "The menu of a message does not say whose it is.");
    await desk.click("Clear search");
  });

  await step("muted stays quiet, archived comes back with the next message", async () => {
    await desk.click("Chat menu");
    await desk.click("Mute");
    await desk.see("no emails about messages");
    await desk.click("Chat menu");
    await desk.click("Archive");
    await desk.see("Archived until something new arrives");
    await still();
    await desk.click(row(talk.conversationId));
    await say(other, quiet.conversationId, "Hello?");
    await desk.hear("Hello?");
    const { chat } = await read(seller, quiet.conversationId);
    assert(chat.muted && !chat.archived && chat.unread === 1);
  });

  await step("a tour: two times, one tap, and both know. It moves only when the other one agrees", async () => {
    await phone.click(row(talk.conversationId));
    await phone.click("Request a tour");
    await phone.see("Choose tour times");
    await still();
    await phone.click("css=fieldset label:nth-child(3)");
    await phone.click("10 AM");
    await phone.click("2:30 PM");
    // Taking one out again leaves the keyboard at the other one.
    const at = () => phone.evaluate("document.activeElement.getAttribute('aria-label') ?? ''");
    for (let tries = 0; !(await at()).startsWith("Remove"); tries += 1) { assert(tries < 80, "The keyboard finds no way to the chosen times."); await phone.press("Tab"); }
    const [first] = [await at()];
    await phone.press("Enter");
    await soon(async () => assert.match(await at(), /^Remove .*2:30/));
    assert.match(first, /10:00/);
    await phone.click("10 AM");
    await phone.click("Send 2 times");
    await phone.see("You suggested times for a tour");
    await phone.see("Not confirmed until Nora picks one.");
    await desk.hear("Maya suggested times for a tour");
    await still();
    await desk.click("at 10:00 AM PT");
    await phone.hear("Nora confirmed the tour.");
    const agreedAt = async () => (await read(buyer, talk.conversationId)).tours.filter(({ status }) => status === "CONFIRMED")
      .map(({ startsAt }) => new Date(startsAt).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles" }));
    assert.deepEqual(await agreedAt(), ["10:00:00 AM"]);
    await desk.click("Change");
    await desk.see("stays until Maya accepts a new time");
    await still();
    await desk.click("4 PM");
    await desk.click("Send time");
    await phone.hear("Nora suggested a new time for your tour");
    assert.deepEqual(await agreedAt(), ["10:00:00 AM"]);
    await still();
    await phone.click("at 4:00 PM PT");
    await desk.hear("Maya confirmed the tour.");
    assert.deepEqual(await agreedAt(), ["4:00:00 PM"]);
    await desk.click("Say how to get in");
    await desk.send("Input.insertText", { text: "Ring at the green gate." });
    await desk.press("Enter");
    await desk.gone("Say how to get in");
    await phone.hear("How to get in: Ring at the green gate.");
    const tour = (await read(buyer, talk.conversationId)).tours.find(({ status }) => status === "CONFIRMED");
    const calendar = path(talk.conversationId, `/tours/${tour.id}/calendar`);
    for (const who of [buyer, seller]) assert.match((await request(who, calendar)).text, /BEGIN:VEVENT/);
    await request(other, calendar, { expect: 404 });
    await request(other, path(talk.conversationId, `/tours/${tour.id}`), { body: { answer: "cancel" }, expect: 404 });
  });

  await step("all tours on one page, where both can answer and call off, and the other one's changes by itself", async () => {
    const soonest = new Date(Math.ceil(Date.now() / 1_800_000) * 1_800_000 + 30 * 3_600_000);
    await addTour(db, quiet.conversationId, { by: other.id, slots: [soonest] });
    await Promise.all([desk.click("1 tour"), phone.click("Back to all chats").then(() => phone.click("1 tour"))]);
    await phone.see("Coming up");
    await phone.see("How to get in: Ring at the green gate.");
    const way = await phone.evaluate("(({ href, rel, target }) => ({ href, rel, target }))([...document.links].find((link) => link.innerText === 'Get directions'))");
    assert.match(way.href, /^https:\/\/www\.google\.com\/maps\//);
    assert.deepEqual([way.rel, way.target], ["noreferrer", "_blank"]);
    await desk.see("Omar suggested a time");
    assert.doesNotMatch(await desk.text(), /Get directions/); // it is the seller's own home
    await desk.click(`css=[data-about="${quiet.conversationId}"] button.secondary`);
    await desk.gone("Your turn");
    assert.equal((await read(other, quiet.conversationId)).tours[0].status, "CONFIRMED");
    await phone.click("Cancel");
    await phone.see("Cancel this tour?");
    await phone.click("Cancel tour");
    await phone.see("No tours yet");
    await desk.hear("Maya canceled the tour");
    const others = (await request(other, "/tours")).text;
    assert(others.includes(quiet.conversationId) && !others.includes(talk.conversationId));
    await desk.click(`css=[data-about="${talk.conversationId}"] a.button`);
    await phone.click("Open messages");
    await phone.click(row(talk.conversationId));
  });

  await step("on the way to a tour the words for it are one tap away", async () => {
    await addTour(db, talk.conversationId, { answeredBy: seller.id, by: buyer.id, slots: [new Date(Date.now() + 3_600_000)] });
    await go(phone, `/messages/${talk.conversationId}`);
    await phone.fill("Message to Nora", ""); // what she had begun to write goes before any ready words
    await phone.click("Running late");
    assert.equal(await phone.evaluate("document.querySelector('textarea').value"), "I'm running about 10 minutes late.");
    await phone.click("Add a tour, a letter or a quick reply");
    await still();
    await phone.see("Tell me more");
    assert(!(await phone.text()).includes("I'd like to see it"), "She is asked whether she would like to see a home she is on the way to.");
    await phone.press("Escape");
    await phone.fill("Message to Nora", "");
    await phone.see("I'm here");
  });

  await step("after a tour both are asked once how it was, and can say that it did not happen. The page stands being translated", async () => {
    await phone.evaluate(TRANSLATE);
    const [over] = [new Date(Date.now() - 2 * 3_600_000)];
    await db.query(`UPDATE public."Tour" SET slots = ARRAY[$2::timestamptz], "startsAt" = $2 WHERE "conversationId" = $1 AND status = 'CONFIRMED'`, [talk.conversationId, over]);
    await clock("Close past tours");
    await clock("Close past tours");
    await Promise.all([phone.hear("How was your tour?"), phone.hear("Write a letter of intent")]);
    for (const who of [buyer, seller]) assert.equal((await request(who, "/api/notifications/feed?show=all")).text.split("How was your tour").length, 2);
    // The seller has written since that tour.
    assert(!(await desk.text()).includes("How was your tour?"));
    await phone.click("Not for me");
    await phone.see("Not the right home?");
    await still();
    await phone.click("Keep it");
    await phone.gone("Not the right home?");
    await phone.click("It didn't happen");
    await phone.see("Choose tour times");
    await phone.press("Escape");
    // The sheet from the head closes with the last tour in it, and the next one does not open it again.
    const [sheets, day] = ["document.querySelectorAll('dialog[open]').length", new Date(Date.now() + 3 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })];
    const suggest = (time) => request(seller, path(talk.conversationId, "/tours"), { body: { clientActionId: randomUUID(), minutes: 30, note: "", times: [`${day}T${time}`] } });
    await suggest("11:00");
    await phone.click("Pick a tour time");
    await phone.click("css=dialog[open] button[data-quiet]");
    await soon(async () => assert.equal(await phone.evaluate(sheets), 0));
    await suggest("12:00");
    await phone.hear("12:00 PM");
    assert.equal(await phone.evaluate(sheets), 0);
    await phone.click("at 12:00 PM PT");
    await phone.see("Get directions");
  });

  await step("no is one tap, and either side can end what has begun. What the other one was writing stays theirs", async () => {
    // As from a mail, straight to the chat. That counts as read, too.
    await go(phone, `/messages/${unwanted.conversationId}`);
    await soon(async () => assert.equal((await read(buyer, unwanted.conversationId)).chat.unread, 0));
    await phone.click("Decline");
    await phone.see("Decline this invite?");
    await phone.click("Decline");
    await phone.see("You declined this invite.");
    await desk.click(row(unwanted.conversationId));
    await desk.see("Maya declined this invite.");
    await desk.click(row(talk.conversationId));
    await desk.fill("Message to Maya", "One more thing");
    await phone.click("Back to all chats");
    await phone.click(row(talk.conversationId));
    await phone.click("Chat menu");
    await phone.click("End chat");
    await phone.see("End this chat?");
    await phone.click("End chat");
    await phone.see("Other sellers can still find you.");
    await desk.hear("Maya ended this chat.");
    await desk.see("Not sent: One more thing");
    await desk.see("Saturday would be best.");
    assert.equal(await desk.evaluate("document.querySelectorAll('textarea').length"), 0);
    assert.equal((await say(seller, talk.conversationId, "One more thing", 409)).json.code, "DEAL_CLOSED");
  });

  await step("nobody else learns anything, not even that there is a chat", async () => {
    const answers = (id) => Promise.all([
      request(buyer, path(id), { expect: 404 }),
      request(buyer, path(id), { body: { muted: true }, expect: 404, method: "PATCH" }),
      request(buyer, path(id, "/read"), { body: { seq: 1 }, expect: 404 }),
      request(buyer, path(id, "/tours"), { expect: 404 }),
      say(buyer, id, "Hi", 404),
    ]);
    const [, real, made] = await Promise.all([phone.go(`/messages/${quiet.conversationId}`), answers(quiet.conversationId), answers(NOBODY)]);
    await phone.see("This chat isn't available");
    assert.deepEqual(real.map(({ text }) => text), made.map(({ text }) => text));
    assert.deepEqual((await request(buyer, `/api/conversations?ids=${quiet.conversationId}`)).json.rows, []);
  });
}

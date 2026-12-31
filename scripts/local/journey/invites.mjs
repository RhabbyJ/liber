import { setTimeout as sleep } from "node:timers/promises";

export const title = "Invites";

/** One seller, several buyers, all in windows of their own: writing, answering, asking again, taking back, running out of time. */
export default async function walk({ assert, cast, clock, db, fine, id, open, request, step }) {
  // Advice of the development server about the first photo in view.
  fine(/Largest Contentful Paint/);
  const [maya, omar, sven, nora, theo] = await Promise.all([
    cast.buyer("Maya Reed"), cast.buyer("Omar Ruiz"), cast.buyer("Sven Stone"),
    cast.seller("Nora Ellison", [{ photos: ["house-1"] }, { beds: 2, price: 1_900_000 }, {}]), cast.seller("Theo Marsh"),
  ]);
  const invitesTo = async ({ profileId }) => (await db.query(`SELECT id, "endReason", "openingNote", "propertyId" FROM public."Invite" WHERE "buyerProfileId" = $1 ORDER BY "sentAt"`, [profileId])).rows;
  const told = async ({ id }) => (await db.query(`SELECT type::text FROM public."Notification" WHERE "userId" = $1 ORDER BY "createdAt"`, [id])).rows.map(({ type }) => type);
  const [phone, desk] = await Promise.all([open(maya, "/buyer/invites", { width: 375 }), open(nora, `/buyers/${maya.profileId}`)]);

  await step("one buyer, one home, some words of one's own, and a look at what she gets", async () => {
    await phone.see("No invites yet");
    await desk.settle(); // before its scripts run, the link leads to the page instead of the overlay
    await desk.click("Invite Maya");
    await desk.see("Which home?");
    await desk.fill("Your own words", "Call me at 626 555 0123.");
    await desk.see("Leave out phone numbers");
    await desk.fill("Your own words", "The garden gets the morning sun.");
    await desk.gone("Leave out phone numbers");
    await desk.click("Offer details");
    // The best fitting one is chosen, and what she gets follows the choice.
    const card = "[...document.querySelectorAll('.rail')].find((rail) => rail.innerText.includes('What Maya gets')).innerText";
    assert.match(await desk.evaluate(card), /\$1,100,000/);
    await desk.click("css=label:has(input[name=homeId]):not(:has(input:checked)):has([class*=line])", { nth: 1 });
    assert.match(await desk.evaluate(card), /\$1,900,000/);
    // Closed without sending: Maya's page goes on with that home, and the form with the words.
    await desk.press("Escape");
    await desk.click(`css=a[href$='?home=${nora.homeIds[1]}']`);
    await desk.see("Which home?");
    assert.match(await desk.evaluate(card), /\$1,900,000/);
    await desk.click("css=label:has(input[name=homeId]):has(img)"); // the one with a photo
    await desk.click("See the whole page");
    await desk.see("What Maya sees");
    await desk.see("Would you like more photos or details?");
    await desk.press("Escape");
    // Two presses, one invite, and Maya's page stands on the home that was offered.
    await desk.evaluate("(() => { const send = [...document.querySelectorAll('button[type=submit]')].find((button) => button.getClientRects().length && button.textContent === 'Send invite'); send.click(); send.click(); })()");
    await desk.see("Invite sent to Maya");
    await desk.see("See your invite");
    assert.deepEqual((await invitesTo(maya)).map(({ openingNote }) => openingNote), ["The garden gets the morning sun."]);
  });

  await step("it arrives by itself, and the seller learns that it was seen", async () => {
    await phone.hear("Reply to Nora within 48 hours");
    assert.match(await phone.evaluate("document.querySelector('.shell-nav a[href=\"/buyer/invites\"]').textContent"), /^\d?Invites, \d waiting$/);
    await desk.click("css=.shell-nav a[href='/seller/invites']");
    await desk.see("Not seen yet");
    await phone.click("css=main article a");
    await phone.see("How it fits you");
    await phone.see("The garden gets the morning sun.");
    // A photo has an address of its own, so Back closes it and stays on the invite.
    await phone.click("css=main button[aria-label*='hoto 1 of 1']");
    await phone.at(/\?photo=1$/);
    await phone.evaluate("history.back()");
    await phone.at(/^\/buyer\/invites\/[^?]+$/);
    await desk.gone("Not seen yet", { seconds: 75 });
    await desk.see("48 h left");
  });

  await step("a reply accepts it, and the home keeps its page", async () => {
    // She has begun to answer on her tablet as well.
    const tablet = await open(maya, await phone.evaluate("location.pathname"), { width: 768 });
    await tablet.click("Reply");
    await tablet.see("Sending accepts the invite and opens a chat with Nora.");
    await phone.click("Reply");
    await phone.see("I'd like to see it");
    await phone.click("Send");
    await phone.see("Write a reply, or pick one.");
    await phone.click("I'd like to see it");
    await phone.fill("Your reply", "I'd like to see this home. Is Sunday possible?");
    await phone.click("Send");
    await phone.at(/^\/messages\//);
    await phone.see("Is Sunday possible?");
    await tablet.hear("You replied already. This goes to your chat with Nora.");
    await tablet.close();
    // The invite has gone over to the ones they are in contact about.
    await desk.hear("Nothing is waiting for a reply.");
    await desk.click("In contact");
    await desk.see("Is Sunday possible?");
    await phone.click("css=main a[href^='/buyer/invites/']");
    await phone.see("Open chat");
    await phone.see("How it fits you");
    assert.equal(await phone.evaluate("document.querySelector('.shell-nav a[href=\"/buyer/invites\"]').textContent"), "Invites");
  });

  const [{ propertyId: home }] = await invitesTo(maya);
  const { inviteId: waiting } = await cast.invite(nora, omar, { home: nora.homeIds.indexOf(home), hoursAgo: 30 });
  const reader = await open(omar, `/buyer/invites/${waiting}`, { width: 375 });

  await step("a new price is told ten minutes later, on the invite and in the chat", async () => {
    await desk.go(`/seller/properties/${home}/edit`, { status: 200 });
    await desk.see("Buyers you've invited will hear of a new price.");
    await desk.fill("Asking price", "1050000");
    await desk.click("css=#price button[type=submit]");
    const saved = async () => (await db.query(`SELECT 1 FROM public."SellerProperty" WHERE id = $1 AND price = 1050000`, [home])).rowCount;
    for (let tries = 0; !await saved(); tries += 1) { assert(tries < 80, "The new price was not saved."); await sleep(100); }
    // The chats have to be older than the change: a price from before a chat is no news in it.
    await db.query(`UPDATE public."Conversation" SET "createdAt" = "createdAt" - interval '11 minutes' WHERE id IN (SELECT conversation_id FROM app_private.deals WHERE property_id = $1)`, [home]);
    await db.query(`UPDATE public."SellerProperty" SET "updatedAt" = "updatedAt" - interval '11 minutes' WHERE id = $1`, [home]);
    await clock("Tell buyers of new prices");
    await reader.hear("Down $50,000 since your invite");
    await phone.hear("Down $50,000 since your invite");
    await phone.click("Open chat");
    await phone.at(/^\/messages\//);
    await phone.see("The price is now $1,050,000.");
    for (const buyer of [maya, omar]) assert.equal((await told(buyer)).filter((kind) => kind === "PRICE_CHANGED").length, 1, `${buyer.name} was told the new price more or less than once.`);
  });

  await step("a reminder goes out once, and what nobody answered can be taken back", async () => {
    await reader.see("Would you like to schedule a private viewing");
    await desk.click("css=.shell-nav a[href='/seller/invites']");
    await desk.click("css=main a[href*='show=waiting']");
    await desk.click("Send a reminder");
    await desk.see("Remind Omar?");
    await desk.click("Send reminder");
    await desk.see("Seen, reminder sent");
    await reader.hear("Just a reminder about my invite.");
    await desk.click("More for Omar");
    await desk.click("Withdraw invite");
    await desk.see("Withdraw this invite?");
    await desk.click("Withdraw");
    await desk.see("Nothing is waiting for a reply.");
    await desk.click("Past");
    await desk.see("You withdrew this invite.");
    await reader.hear("Nora withdrew this invite.");
    assert.equal(await reader.evaluate("[...document.querySelectorAll('main button')].filter((button) => /Reply|Decline/.test(button.innerText)).length"), 0);
  });

  await step("what changed while somebody was writing is said, and their words stay", async () => {
    await desk.go(`/seller/invite/${sven.profileId}?home=${home}`, { status: 200 });
    // What she wrote to Maya about this home is one press away.
    await desk.click("Same words as last time");
    assert.equal(await desk.evaluate("document.querySelector('textarea').value"), "The garden gets the morning sun.");
    await desk.fill("Your own words", "There is room for a workshop.");
    const { inviteId } = await cast.invite(nora, sven, { home: nora.homeIds.indexOf(home), hoursAgo: 0 });
    await desk.click("Send invite");
    await desk.see("You already have an open invite with this buyer for this home.");
    await desk.see("Choose a home first.");
    assert.equal(await desk.evaluate("document.querySelector('textarea').value"), "There is room for a workshop.");
    assert.equal((await invitesTo(sven)).length, 1);

    // He says no to it, but what leaves his browser names somebody else's invite: that one stays.
    const { inviteId: foreign } = await cast.invite(theo, omar, { hoursAgo: 1 });
    const page = await open(sven, "/buyer/profile");
    await page.see("1 invite waiting for your reply");
    await page.go(`/buyer/invites/${inviteId}`, { status: 200 });
    await page.click("Decline");
    await page.see("Decline this invite?");
    await page.see("If you change your mind, you can let Nora know here.");
    await page.evaluate(`document.querySelector("dialog[open] form").addEventListener("formdata", ({ formData }) => formData.set("inviteId", ${JSON.stringify(foreign)}), { once: true })`);
    await page.click("Decline");
    await page.see("This is no longer available.");
    assert.equal((await invitesTo(omar)).at(-1).endReason, null);
    await page.click("Keep it");
    await page.click("Decline");
    await page.see("Decline this invite?");
    await page.click("Decline");
    await page.see("If you change your mind, let Nora know.");
    await desk.go("/seller/invites?show=past", { status: 200 });
    await desk.see("Sven declined this invite.");
    // On a slow line the panel is there with the press, also where a build has not loaded its page ahead.
    await desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 1_500, offline: false, uploadThroughput: -1 });
    await desk.click("Invite to another home");
    assert.equal(await desk.evaluate("document.querySelectorAll('dialog[open]').length"), 1, "Nothing answered the press.");
    await desk.send("Network.emulateNetworkConditions", { downloadThroughput: -1, latency: 0, offline: false, uploadThroughput: -1 });
    await desk.see("Sven declined this home on");
    assert.notEqual(await desk.evaluate("document.querySelector('input[name=homeId]:checked').value"), home);

    // Until he does change his mind. The form lay over the list.
    await desk.press("Escape");
    await page.click("I'm still interested");
    await page.see("that you're still interested.");
    await desk.hear("Still interested");
    await desk.click(`css=main a[href$='/seller/invite/${sven.profileId}?home=${home}']`);
    await desk.see("Sven is still interested in this home.");
    assert.equal(await desk.evaluate("document.querySelector('input[name=homeId]:checked').value"), home);
    assert.deepEqual((await told(nora)).filter((kind) => kind === "STILL_INTERESTED"), ["STILL_INTERESTED"]);
  });

  await step("an invite whose answer got lost is known to be out, and goes out once", async () => {
    const lena = await cast.buyer("Lena Fox");
    await desk.go(`/seller/invite/${lena.profileId}?home=${home}`, { status: 200 });
    await desk.evaluate(`void (window.fetch = ((real) => async (...request) => {
      const answer = await real(...request);
      if (request[1]?.method !== "POST" || !location.pathname.startsWith("/seller/invite/")) return answer;
      window.fetch = real;
      throw new TypeError("The answer got lost.");
    })(window.fetch))`);
    await desk.click("Send invite");
    await desk.at(/^\/messages\//);
    await desk.see("Lena F.");
    assert.equal((await invitesTo(lena)).length, 1);
  });

  await step("two homes side by side, the one to reply to and the one she is in contact about", async () => {
    await cast.invite(theo, maya, { hoursAgo: 1 });
    await phone.click("css=main a[href^='/buyer/invites/']"); // on a phone a chat has no menu
    await phone.fill("Your note", "Noisy street, good light.");
    await phone.see("Note saved");
    await phone.click("css=.detail-bar .back-link"); // its buttons stand where the tabs are
    await phone.click("Compare homes");
    await phone.see("How it fits you");
    await phone.see("Reply by");
    await phone.see("From Theo M.");
    await phone.see("Open chat");
    await phone.see("Noisy street, good light.");
    const { text } = await request(nora, "/seller/invites?show=open");
    assert(text.includes("Maya R.") && !text.includes("Noisy street"), "The seller gets the buyer's own note.");
  });

  await step("what a home misses stands on its card, and a long name bends no page", async () => {
    const [long] = await Promise.all([cast.buyer("Venkatanarasimharajuvaripeta Rao"), cast.invite(nora, sven, { home: 1, hoursAgo: 1 })]);
    const page = await open(sven, "/buyer/invites?show=waiting", { width: 375 });
    assert.match(await page.evaluate("document.querySelector(\"main article ul[aria-label*='fit your wishes']\")?.innerText ?? ''"), /Price/);
    const form = await open(nora, `/seller/invite/${long.profileId}`, { width: 375 });
    await form.see("Which home?");
    assert.equal(await form.evaluate("document.documentElement.scrollWidth"), 375, "The page slides sideways.");
    await cast.invite(nora, long, { home: 1, hoursAgo: 1 });
    const list = await open(nora, "/seller/invites?show=waiting", { width: 320 });
    await list.see("Venkatanarasimharajuvaripeta");
    assert(await list.evaluate("[...document.querySelectorAll('main .rows')].every(({ clientWidth, scrollWidth }) => scrollWidth <= clientWidth)"), "A long name pushes the list off the screen.");
  });

  await step("after 48 hours it is over, and both are told once", async () => {
    const { inviteId } = await cast.invite(nora, omar, { home: 2, hoursAgo: 49 });
    // Also before the job has run.
    const { text } = await request(omar, `/buyer/invites/${inviteId}`);
    assert.match(text, /This invite expired without a reply\./);
    await clock("Expire invites");
    for (const [who, type] of [[nora, "INVITE_EXPIRED"], [omar, "INVITE_MISSED"]]) assert.equal((await told(who)).filter((kind) => kind === type).length, 1, `${who.name} was told ${type} more or less than once.`);
  });

  await step("the way back leads to the part of the list somebody came from", async () => {
    for (const [width, isNew] of [[1440, true], [375, false]]) {
      const page = await open(omar, "/buyer/invites?show=past", { width });
      await page.click(`300 Nora ${id} Street`);
      await page.see("This invite expired without a reply.");
      // Safari and Firefox only know since lately where a tab came from. Without that it is a link like any other.
      if (!isNew) await page.evaluate("void Object.defineProperty(window, 'navigation', { configurable: true, value: undefined })");
      await page.click("css=main .back-link");
      await page.at(isNew ? "/buyer/invites?show=past" : "/buyer/invites");
    }
  });

  await step("an invite is between two people", async () => {
    const [{ id }] = await invitesTo(maya);
    const nobody = "00000000-0000-4000-8000-000000000001";
    const refused = (who, addresses, expect) => addresses.map((address) => request(who, address, { expect }));
    await Promise.all([
      ...refused(sven, [`/buyer/invites/${id}`, `/buyer/invites/${nobody}`], 404),
      ...refused(nora, ["/buyer/invites", "/buyer/invites/compare", `/buyer/invites/${id}`], 404),
      ...refused(maya, ["/seller/invites", `/seller/invite/${omar.profileId}`], 404),
    ]);
    const { text } = await request(theo, "/seller/invites");
    assert(!text.includes("Sven S.") && text.includes("Omar R."), "The other seller's list is wrong.");
  });
}

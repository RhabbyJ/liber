import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { loginCode } from "../login-code.mjs";
import { PASSWORD } from "../people.mjs";

export const title = "Accounts";

/** The way in for somebody new, the way back for somebody who forgot, the account itself, and nothing for anybody else. */
export default async function walk({ assert, cast, db, fine, id, open, request, step }) {
  // How another tab of somebody who logs out finds out.
  fine(/401 \(Unauthorized\) \S+\/api\/(notifications|realtime-token)$/);
  const [boss, maya, ann, leo, ida, tom, vera, sam, omid, rosa] = await Promise.all([
    cast.admin("Blair Boss"),
    ...["Maya Rivera", "Ann Example", "Leo Marsh", "Ida Olsen", "Tom", "Vera Lind"].map((name) => cast.newcomer("BUYER", { name })),
    ...["Sam", "Omid Nazari"].map((name) => cast.newcomer("SELLER", { access: "PENDING", name })), cast.buyer("Rosa Bell", { badges: [] }),
  ]);
  const email = (name) => `accounts-${id}-${name}@liber.test`;
  /** A browser that nobody has signed in to. */
  const browser = (name, address, width) => open({ cookies: [], email: `${name}-${id}` }, address, { width });
  const logIn = async (page, who, password = PASSWORD) => {
    await page.fill("Email", who);
    await page.fill("Password", password);
    await page.press("Enter");
  };
  const account = async (address) => (await db.query(`SELECT "User".name, roles::text[], email_confirmed_at IS NOT NULL AS confirmed FROM public."User" JOIN auth.users USING (id) WHERE auth.users.email = $1`, [address])).rows[0];
  const tokenOf = async (address, type) => (await db.query(
    `SELECT token_hash FROM auth.one_time_tokens token JOIN auth.users person ON person.id = token.user_id
     WHERE $1 IN (person.email, person.email_change) AND token_type::text = $2 ORDER BY token.created_at DESC LIMIT 1`, [address, type],
  )).rows[0].token_hash;
  /** No mail leaves this computer, and Supabase keeps only the hash of address and code. So the code becomes one we know. */
  const codeOf = async (address, type) => {
    const code = "20260707";
    await db.query(
      `WITH mail AS (
         UPDATE auth.one_time_tokens token SET token_hash = regexp_replace(token_hash, '[0-9a-f]{56}$', $3) FROM auth.users person
         WHERE person.id = token.user_id AND $1 IN (person.email, person.email_change) AND token_type::text = $2 RETURNING person.id, token_hash
       ) UPDATE auth.users person SET ${type} = mail.token_hash FROM mail WHERE mail.id = person.id`,
      [address, type, createHash("sha224").update(address + code).digest("hex")],
    );
    return code;
  };

  // People who have nothing to do with each other.
  await Promise.all([
    step("a guest sees what LiberDoor is and is inside within a minute", async () => {
      const page = await browser("nora", "/");
      await page.click("For sellers");
      await page.see("Selling? Show your home only to buyers you choose.");
      const top = await page.evaluate(`document.getElementById("sellers").getBoundingClientRect().top`);
      assert(top >= 0 && top < 200, `The part for sellers starts ${top} px from the top.`);
      await page.click("Add your home");
      await page.at("/signup?role=seller");
      await page.see("We check it, then you invite buyers.");
      await page.click("Create account");
      await page.see("Enter your name.");
      await page.fill("Full name", "Nora");
      await page.see("Your first and last name, as on your ID.");
      await logIn(page, email("nora"), randomUUID());
      await page.see("Add your last name, if you have one.");
      await page.fill("Full name", "Nora Kim");
      await page.see("Others see Nora K.");
      await page.press("Enter");
      await page.at("/seller/properties/new");
      assert.deepEqual(await account(email("nora")), { confirmed: true, name: "Nora Kim", roles: ["SELLER"] });
    }),

    step("logging in without leaving the map", () => Promise.all([1440, 375].map(async (width) => {
      const map = "/?beds=3";
      const page = await browser(`over-${width}`, map, width);
      const ways = await page.evaluate(`[...new Set([...document.querySelectorAll("a[href^='/login']")].map((link) => link.getAttribute("href")))]`);
      assert.deepEqual(ways, [`/login?next=${encodeURIComponent(map)}`], "A link to the login forgets the search.");
      await page.evaluate("window.stayed = true; void 0");
      await page.click("Log in");
      await page.at(`/login?next=${encodeURIComponent(map)}`);
      await logIn(page, ida.email, "not it");
      await page.see("Wrong email or password.");
      // Sent with Enter, so the box has the keyboard already, and focus says nothing.
      assert.match(await page.evaluate("document.querySelector('dialog[open] .field-error[role=alert]')?.textContent ?? ''"), /Wrong email or password/);
      await page.press("x");
      await page.gone("Wrong email or password.");
      assert.equal(await page.evaluate("document.querySelector('dialog[open] input[type=password]').value"), "x", "What is typed next doesn't replace the wrong password.");
      await page.click("Create an account");
      await page.see("How will you use LiberDoor?");
      await page.click("css=dialog a[href^='/login']");
      await page.see("Forgot password?");
      await page.evaluate("history.back(); void 0");
      await page.gone("Forgot password?");
      assert.equal(await page.url(), map, "One step back does not lead to the map again.");
      // Whoever read down the list as a guest starts at its top as somebody else.
      const list = `(matchMedia("(min-width: 1008px)").matches ? document.querySelector("section[aria-label=Buyers]") : document.documentElement)`;
      await page.evaluate(`${list}.scrollTo(0, 1e6); void 0`);
      await page.click("Log in");
      await logIn(page, ida.email);
      await page.at(map);
      await page.see("Messages");
      assert(await page.evaluate("window.stayed && !document.querySelector('dialog[open]')"), "The map was loaded anew, or the form is still there.");
      assert.equal(await page.evaluate(`${list}.scrollTop`), 0, "The list is not at its top.");
      await page.go("/login");
      await page.at("/buyer/profile");
    }))),

    step("a code confirms an address, once, and a link alone lets nobody in", async () => {
      await db.query("UPDATE auth.users SET email_confirmed_at = NULL WHERE id = $1", [maya.id]);
      const phone = await browser("phone", "/login?next=%2Fmessages", 375);
      await phone.see("Log in to see your messages");
      await logIn(phone, maya.email);
      await phone.at("/signup/verify");
      await phone.fill("8-digit code", "00000000");
      await phone.see("Wrong or old code. Only the newest works.");
      const code = await codeOf(maya.email, "confirmation_token");
      const tablet = await browser("tablet", `/auth/confirm?token_hash=${await tokenOf(maya.email, "confirmation_token")}&type=signup`, 768);
      await tablet.see(`Enter the password you chose for ${maya.email}.`);
      await tablet.fill("Password", "not the one of the sign-up");
      await tablet.press("Enter");
      await tablet.see("That's not the password you signed up with.");
      assert.equal((await account(maya.email)).confirmed, false, "Opening the link has confirmed the address.");
      await phone.fill("8-digit code", ` ${code} `);
      await phone.at("/messages");
      await tablet.fill("Password", PASSWORD);
      await tablet.press("Enter");
      await tablet.at("/buyer/profile");
    }),

    step("an admin's password alone opens nothing: a code from the phone does, set up at the first login", async () => {
      await db.query("DELETE FROM auth.mfa_factors WHERE user_id = $1", [boss.id]);
      const desk = await browser("desk", "/login?next=%2Fadmin%2Fpeople");
      await logIn(desk, boss.email);
      await desk.see("Set up your login code");
      await desk.go("/admin");
      await desk.at("/login/code?next=%2Fadmin");
      await desk.click("Start");
      await desk.click("Can't scan it?");
      const secret = (await desk.evaluate(`document.querySelector("[class*=key]").textContent`)).replaceAll(" ", "");
      await desk.fill("6-digit code", "111111");
      await desk.see("That's not the code.");
      await desk.fill("6-digit code", loginCode(secret));
      await desk.at("/admin");
      // The next login is asked for one, too.
      const phone = await browser("pocket", "/login?next=%2Fadmin", 375);
      await logIn(phone, boss.email);
      await phone.see("Enter your login code");
      await phone.fill("6-digit code", loginCode(secret));
      await phone.at("/admin");
    }),

    step("new terms are asked about once, on whichever page somebody is", async () => {
      await db.query(`UPDATE public."User" SET "termsVersion" = NULL WHERE id = $1`, [ida.id]);
      const page = await open(ida, "/buyer/profile", { width: 375 });
      await page.see("We have new terms and a new privacy policy.");
      await page.click("I agree");
      await page.gone("We have new terms");
      await page.go("/messages", { status: 200 });
      await page.gone("We have new terms");
    }),

    step("everybody can take along what LiberDoor knows about them", async () => {
      const { headers, text } = await request(rosa, "/account/data");
      assert.match(headers.get("content-disposition"), /^attachment/);
      assert.equal(JSON.parse(text).account.email, rosa.email);
      await request(null, "/account/data", { expect: [307, 401] });
    }),

    step("a forgotten password: a code, a new one, and everybody else is out", async () => {
      const page = await browser("laptop", "/login?next=%2Faccount");
      await logIn(page, leo.email, "not it");
      await page.click("Forgot password?");
      await page.see("Forgot your password?");
      await sleep(2_000);
      await page.gone("Wrong email or password."); // The answer to a try that somebody has left behind.
      await page.fill("Email", `mistyped-${leo.email}`);
      await page.click("Send code");
      await page.see(`If mistyped-${leo.email} has a LiberDoor account, a code is on its way.`);
      await page.click("Use another address");
      await page.see("Forgot your password?");
      await page.fill("Email", leo.email);
      await page.click("Send code");
      await page.see(`If ${leo.email} has a LiberDoor account, a code is on its way.`);
      // Back from the mail through the page for logging in.
      await page.go("/login", { status: 200 });
      await page.click("Enter it");
      await page.at("/forgot-password/verify");
      await page.fill("8-digit code", await codeOf(leo.email, "recovery_token"));
      await page.see("Choose a new password");
      await page.fill("New password", randomUUID());
      await page.press("Enter");
      await page.see("Your new password is saved.");
      await page.at("/account"); // where they were going
      await request(leo, "/account", { expect: 307 });
    }),

    step("a page for another account of the same person", async () => {
      const page = await browser("shared", "/login?next=%2Fseller%2Fproperties");
      await logIn(page, tom.email);
      await page.see("Your account is for buying.");
      await page.click("Use another account");
      await page.at("/login?next=%2Fseller%2Fproperties");
      await logIn(page, sam.email);
      await page.at("/seller/properties");
    }),

    step("whoever chose the wrong side adds the other one, once", async () => {
      const sideOf = async ({ id }) => (await db.query(
        `SELECT person.roles::text[], access.status::text AS access, (SELECT count(*)::integer FROM public."AdminAuditLog" WHERE action = 'person.side_added' AND "targetId" = person.id::text) AS added
         FROM public."User" person LEFT JOIN public."SellerAccess" access ON access."userId" = person.id WHERE person.id = $1`, [id])).rows[0];
      // A buyer, in two windows at once.
      const [phone, desk] = await Promise.all([open(vera, "/account", { width: 375 }), open(vera, "/account")]);
      await phone.see("Your account is for");
      await phone.click("Start selling");
      await phone.see("Once we've verified it, you see whole profiles and can invite buyers.");
      // The keyboard starts on "Cancel", so one Enter too many changes nothing.
      await phone.press("Enter");
      await phone.gone("Start selling, too?");
      assert.deepEqual(await sideOf(vera), { access: null, added: 0, roles: ["BUYER"] });
      await Promise.all([phone, desk].map(async (page) => { await page.click("Start selling"); await page.see("Start selling, too?"); }));
      await Promise.all([phone, desk].map((page) => page.click("Start selling")));
      await Promise.all([phone, desk].map((page) => page.at("/seller/properties/new")));
      assert.deepEqual(await sideOf(vera), { access: "PENDING", added: 1, roles: ["BUYER", "SELLER"] });
      await desk.see("Homes");
      await desk.go("/account", { status: 200 });
      await desk.see("Buying and selling");
      assert(!/Start (buying|selling)/.test(await desk.text()), "There is still a side to add.");
      await request(vera, `/buyers/${rosa.profileId}`, { expect: 404 });

      // A seller, on a page that is not for them.
      const page = await open(omid, "/buyer/profile");
      await page.see("This page is for buyers");
      await page.see("Your account is for selling.");
      await page.click("Start buying");
      await page.see("Say what you want. Sellers can then invite you.");
      await page.click("Start buying");
      await page.gone("This page is for buyers");
      await page.at("/buyer/profile");
      assert.deepEqual(await sideOf(omid), { access: "PENDING", added: 1, roles: ["SELLER", "BUYER"] });
    }),

    step("every page for sellers tells a buyer whom it is for", async () => {
      const page = await open(tom, "/seller/properties");
      for (const address of ["/seller/properties", "/seller/invites", "/saved", "/saved/searches", `/buyers/${rosa.profileId}`, "/buyers/nobody"]) {
        await page.go(address);
        await page.see("This page is for sellers");
        await page.see("Start selling");
      }
    }),

    step("a link to a place on a page arrives there, and Back leads to where somebody was", async () => {
      const [page, guest] = [await open(rosa, "/how-it-works"), await browser("reader", "/how-it-works")];
      /** Waits until this place of the page stands so far from the top of the window. */
      const stands = async (when, who, place, isRight) => {
        const where = () => who.evaluate(`Math.round(document.getElementById("${place}")?.getBoundingClientRect().top ?? NaN)`);
        for (let tries = 0; !isRight(await where()); tries += 1) {
          assert(tries < 100, `${when}, "${place}" is ${await where()} px from the top of ${await who.url()}.`);
          await sleep(80);
        }
        return where();
      };
      const onTop = (pixels) => pixels >= 0 && pixels < 100;
      // So low that a page can be scrolled even while it loads, as on a phone on its side. Then as a notice in the bell does.
      await page.size(1440, 420);
      await page.evaluate("scrollTo(0, 300); next.router.push('/buyer/badges#photo-id')");
      await stands("After a notice", page, "photo-id", onTop);

      // A link inside the page is the browser's own, and Next.js knows nothing of it. Both ways on stand further down.
      await guest.click("I'm buying");
      await stands("After the link", guest, "buyers", onTop);
      await guest.click("Add your home");
      await guest.see("How will you use LiberDoor?");
      const further = (pixels) => pixels < -200;
      const left = await stands("Behind the form", guest, "buyers", further);
      await guest.press("Escape");
      await guest.gone("How will you use LiberDoor?");
      await stands("Behind the closed form", guest, "buyers", (pixels) => Math.abs(pixels - left) <= 2);
      await guest.click("Look around the map");
      await guest.at("/");
      await guest.evaluate("history.back(); void 0");
      await stands("Back from the map", guest, "buyers", further);
    }),

    step("guessing: the same words for every address, and then a pause", async () => {
      const said = await Promise.all([ann.email, email("nobody")].map(async (who, index) => {
        const page = await browser(`guesser-${index}`, "/login");
        const words = [];
        // The sixth try has to wait, or a later one: another script may empty the counters in between.
        while (words.length < 15 && !words.at(-1)?.includes("Too many tries.")) {
          await logIn(page, who, `Guess ${words.length}`);
          await page.see("Wrong email or password\\.|Too many tries\\. Wait", { pattern: true });
          words.push((await page.evaluate(`document.querySelector("main").innerText`)).replace(/\d+ (second|minute)s?/, "a while"));
        }
        assert(words.length > 5 && words.length < 15, `The pause comes after ${words.length} tries.`);
        return [...new Set(words)];
      }));
      assert.deepEqual(said[0], said[1], "The answers tell which address has an account.");
    }),
  ]);

  await step("the account: name, address, other devices", async () => {
    // As from an email about something new: "Email settings".
    const [desk, other] = [await open(ann, "/account"), await browser("other", "/account#notifications")];
    const next = email("ann-new");
    // All windows of a walk share one network address, so the guesses above count here, too.
    await db.query("DELETE FROM app_private.rate_limit_buckets WHERE namespace LIKE '%login%'");
    await logIn(other, ann.email);
    await other.at("/account");
    assert.equal(await other.evaluate("location.hash"), "#notifications", "Logging in has lost the place on the page.");
    await desk.click("Change name");
    await desk.fill("Full name", "Anne-Marie O'Neil");
    await desk.see("Others see Anne-Marie O.");
    await desk.click("Save");
    await desk.gone("Your name");
    await desk.click("Change email");
    await desk.fill("New email", next);
    await desk.fill("Your password", PASSWORD);
    await desk.click("Send codes");
    await desk.see(`Code sent to ${next}`);
    await desk.fill(`Code sent to ${next}`, await codeOf(next, "email_change_token_new"));
    await desk.click("Confirm");
    await desk.see(`Your email is now ${next}.`);
    assert.equal((await account(next)).name, "Anne-Marie O'Neil");
    await desk.go("/account");
    await desk.click("Log out there");
    await desk.see("Logged out everywhere else.");
    await other.go("/account");
    await other.at(/^\/login\?.*next=%2Faccount$/);
  });

  await step("logging out leaves nothing behind", async () => {
    const page = await open(ann, "/account", { width: 375 });
    await page.evaluate(`localStorage.setItem("walk", "1"); sessionStorage.setItem("walk", "1")`);
    await page.click("Account menu");
    await page.click("css=form[action='/logout'] button");
    await page.see("You're logged out.");
    assert.equal(await page.evaluate(`localStorage.getItem("walk") ?? sessionStorage.getItem("walk")`), null, "Something of theirs is still in the browser.");
    await page.go("/account");
    await page.at("/login?next=%2Faccount");
  });

  await step("whoever closes their account is out everywhere, and hears why at the door", async () => {
    const [page, other] = await Promise.all([open(rosa, "/account", { width: 375 }), open(rosa, "/buyer/profile")]);
    await page.click("Close account");
    await page.see("Close your account?");
    await page.see("Your profile goes offline.");
    await page.click("Close my account");
    await page.see("Your account is closed.");
    await other.go("/account");
    await other.at(/^\/login\?/);
    await other.go("/login");
    await logIn(other, rosa.email);
    await other.see("You closed this account.");
    const { rows: [profile] } = await db.query(`SELECT "User".status, profile."publishedAt" IS NOT NULL AND "User".status = 'ACTIVE' AS found FROM public."User" JOIN public."BuyerProfile" profile ON profile."userId" = "User".id WHERE "User".id = $1`, [rosa.id]);
    assert.deepEqual(profile, { found: false, status: "SUSPENDED" });
  });

  await step("other sites: no login, no logout, no way out of LiberDoor", async () => {
    const plain = await formOn("/login", { email: maya.email, password: PASSWORD });
    const session = ({ headers }) => headers.getSetCookie().some((cookie) => /^sb-.*auth-token/.test(cookie));
    assert(session(await request(null, "/login", { expect: 303, form: plain })), "The form does nothing before its scripts have loaded.");
    assert(!session(await request(null, "/login", { expect: [403, 500], form: plain, origin: "https://evil.example" })), "Another site can log somebody in.");
    await request(maya, "/logout", { expect: 403, form: new FormData(), origin: "https://evil.example" });
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)"]) {
      for (const page of ["/login", "/signup"]) await leadsTo(maya, `${page}?next=${encodeURIComponent(next)}`, "/buyer/profile");
      await leadsTo(null, `/auth/callback?code=stolen&next=${encodeURIComponent(next)}`, "/auth/confirm");
    }
  });

  await step("every page for guests says what it is", async () => {
    const heads = await Promise.all(["/how-it-works", "/login", "/signup", "/forgot-password", "/terms", "/privacy"].map(async (page) => {
      const { text } = await request(null, page);
      assert(text.match(/<link rel="canonical" href="([^"]+)"/)?.[1].endsWith(page), `${page} names no address of its own.`);
      return [text.match(/<title>(.+?) · LiberDoor<\/title>/)?.[1], text.match(/<meta name="description" content="([^"]+)"/)?.[1]];
    }));
    for (const which of [0, 1]) assert.equal(new Set(heads.map((head) => head[which]).filter(Boolean)).size, heads.length, `Two pages share a title or a description: ${heads}`);
  });

  /** Where an address leads. A page that has begun to load says it in its markup, everything else in a header. */
  async function leadsTo(who, from, to) {
    const { headers, text } = await request(who, from, { expect: 307 });
    const target = headers.get("location")?.replace(/^http:\/\/localhost:\d+/, "") ?? text.match(/NEXT_REDIRECT;\w+;([^;]+);/)?.[1];
    assert.equal(target, to, `${from} leads somewhere else.`);
  }

  /** A form as the browser sends it before any script has loaded. */
  async function formOn(page, fields) {
    const { text } = await request(null, page);
    const plain = (words) => words.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
    const form = new FormData();
    for (const [, name, value = ""] of text.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)) form.append(plain(name), plain(value));
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    return form;
  }
}

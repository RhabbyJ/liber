// Walks the real site the way people use it, on the local database only, in real browser windows.
//
//   npm run journey                      every walk
//   npm run journey -- messages letters  only these
//   npm run journey -- --built           on the production build instead of the development server
//   ID_CHECKS=1 npm run journey          the paid ID checks, on a site that has them (scripts/local/stripe.mjs)
//
// Each file in ./journey is one walk: it exports `title` and a default function that gets the tools below. Every run and
// every walk has people of its own, so walks never meet, can run side by side, and can be repeated.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { openBrowser, signIn } from "./browser.mjs";
import {
  addPhotos, adminClient, createAccounts, createBuyerProfile, createProperty, giveSellerAccess, sendTestInvite, storePhotos, TEST_BUYER,
} from "./people.mjs";
import { sendRequest } from "./request.mjs";
import { callClock, DATABASE_URL, SITE_URL, siteIsRunning, startSite, up } from "./stack.mjs";

const PICTURES = path.resolve("apps/web/.next/journey");
const SIDE_BY_SIDE = 3;
/** The development server restarts by itself once it has used a lot of memory. What it cuts off then proves nothing. */
const CUT_OFF = /ERR_(CONNECTION_(CLOSED|REFUSED|RESET)|EMPTY_RESPONSE|INCOMPLETE_CHUNKED_ENCODING)|ECONN(REFUSED|RESET)|fetch failed|The connection broke off/;
const HOUSE = {
  address: "House", at: [34.1684, -118.129], baths: 2, beds: 3, built: 1948, city: "Pasadena", condition: "MOVE_IN_READY", feet: 1_700,
  features: ["YARD", "GARAGE"], lot: 6_000, parking: 2, price: 1_100_000, stories: 1, type: "HOME", zip: "91104",
};

const began = Date.now();
const names = readdirSync(new URL("./journey/", import.meta.url)).filter((file) => file.endsWith(".mjs")).map((file) => file.slice(0, -4)).sort()
  // Where people have to pay for an ID check first, the other walks would all stop there.
  .filter((name) => (name === "identity") === Boolean(process.env.ID_CHECKS));
const isBuilt = process.argv.includes("--built");
const wanted = process.argv.slice(2).filter((word) => word !== "--built");
for (const name of wanted) if (!names.includes(name)) throw new Error(`There is no walk called ${name}. There are: ${names.join(", ")}.`);

const keys = await up();
const db = new pg.Pool({ connectionString: DATABASE_URL, max: 6 });
const site = await openSite();
const everyone = [];
const failures = [];
// Repeated runs share one address and would otherwise reach the limits for signing in.
await db.query("DELETE FROM app_private.rate_limit_buckets");
const browser = await openBrowser({ keys });
const queue = wanted.length ? [...wanted] : [...names];
await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) {
    await walk(name).catch(async (error) => {
      if (isBuilt || !CUT_OFF.test(error.message)) throw error;
      console.log(`again ${name}: the development server restarted in the middle of it`);
      while (!(await siteIsRunning())) await new Promise((resolve) => setTimeout(resolve, 500));
      await walk(name);
    }).catch((error) => fail(name, error));
  }
}));

await browser.close();
// Keep this run's buyers off the local map. Their conversations stay for a closer look.
await db.query(`UPDATE public."BuyerProfile" SET status = 'PAUSED' WHERE status = 'ACTIVE' AND "userId" = ANY($1::uuid[])`, [everyone.map(({ id }) => id)]);
await db.end();
if (site?.pid && process.platform === "win32") spawnSync("taskkill", ["/pid", String(site.pid), "/T", "/F"]);
else site?.kill();
console.log(failures.length ? `\n${failures.length} FAILED (${seconds(began)}):\n\n${failures.join("\n\n")}` : `\nEverything works (${seconds(began)}).`);
process.exit(failures.length ? 1 : 0);

function fail(name, error) {
  const text = String(error?.message ?? error).trim();
  failures.push(`${name}: ${text}`);
  console.log(`FAIL  ${name}: ${text}`);
}

async function walk(name) {
  const { default: run, title } = await import(new URL(`./journey/${name}.mjs`, import.meta.url));
  const id = randomUUID().slice(0, 6);
  const people = [];
  const pages = [];
  const fine = [];
  let made = 0;
  let steps = 0;

  /** Who is being made with this connection, and logs in afterwards. */
  const waiting = new Map();

  /** Makes accounts and everything they own, all or nothing. */
  const make = async (build) => {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      waiting.set(client, []);
      const result = await build(client);
      await client.query("COMMIT");
      // Only now Supabase knows of an admin's login code.
      await Promise.all(waiting.get(client).map(async (someone) => { someone.cookies = await signIn(keys, someone.email); }));
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };
  const person = async (client, role, called) => {
    const email = `${name}-${id}-${made += 1}@liber.test`;
    const [userId] = await createAccounts(client, adminClient(keys), [{ email, name: called, role }]);
    const someone = { cookies: null, email, id: userId, name: called };
    people.push(someone);
    waiting.get(client).push(someone);
    everyone.push(someone);
    return someone;
  };

  const cast = {
    admin: (called = "Alex Admin") => make((client) => person(client, "ADMIN", called)),
    /** A buyer with a published profile. `wants` overrides TEST_BUYER of people.mjs: areas, budget, types, beds, badges … */
    buyer: (called = "Bobbie Buyer", wants = {}) => make(async (client) => {
      const someone = await person(client, "BUYER", called);
      const { rows: [admin] } = await client.query(`SELECT id FROM public."User" WHERE email = 'admin@liber.test'`);
      return Object.assign(someone, { profileId: await createBuyerProfile(client, someone.id, { ...TEST_BUYER, ...wants }, admin.id) });
    }),
    /** An invite and its conversation. `answered: true` when the buyer has already replied. */
    invite: (seller, buyer, { answered = false, home = 0, hoursAgo = 3 } = {}) => make(async (client) => {
      const conversationId = await sendTestInvite(client, { answeredAgo: answered ? 1 : null, hoursAgo, profileId: buyer.profileId, propertyId: seller.homeIds[home], sellerId: seller.id });
      const { rows: [row] } = await client.query(`SELECT "inviteId" FROM public."Conversation" WHERE id = $1`, [conversationId]);
      return { conversationId, inviteId: row.inviteId };
    }),
    /** Somebody who just signed up: no buyer profile, or a seller with this access ("PENDING", "APPROVED" …). */
    newcomer: (role, { access = null, name: called = "Nico Newcomer" } = {}) => make(async (client) => {
      const someone = await person(client, role, called);
      if (access) await giveSellerAccess(client, someone.id, access);
      return someone;
    }),
    /** An approved seller with homes that are ready for invites, at "100 Sasha <id> Street", "200 Sasha …". Each home overrides HOUSE; `photos: ["house-1"]` adds sample photos. */
    seller: (called = "Sasha Seller", homes = [{}]) => make(async (client) => {
      const someone = await person(client, "SELLER", called);
      await giveSellerAccess(client, someone.id, "APPROVED");
      const homeIds = [];
      for (const [index, home] of homes.entries()) {
        const homeId = await createProperty(client, someone.id, { ...HOUSE, address: `${index + 1}00 ${called.split(" ")[0]} ${id} Street`, ...home });
        if (home.photos) await addPhotos(client, homeId, await storePhotos(adminClient(keys), someone.id, home.photos));
        homeIds.push(homeId);
      }
      return Object.assign(someone, { homeIds });
    }),
  };

  /** The minute passes in which these jobs are due (their names in server/…/jobs.ts). Answers what each of them did. */
  const clock = async (...jobs) => {
    const outcomes = [];
    const missing = () => jobs.filter((name) => !outcomes.some((one) => one.name === name));
    // The site's own clock may just have run them, or take one of them in the same moment.
    for (let tries = 0; missing().length && tries < 3; tries += 1) {
      await db.query(`DELETE FROM public."JobRun" WHERE job = ANY($1)`, [missing()]);
      outcomes.push(...(await (await callClock()).json()).jobs ?? []);
    }
    assert(!missing().length, `There was no job called "${missing()[0]}" to run.`);
    for (const { error, name, ok } of outcomes) assert(ok || !jobs.includes(name), `The job "${name}" failed: ${error}`);
    return outcomes;
  };

  /** A browser window as this person, or as a guest (null). See browser.mjs for what it can do. */
  const open = async (who, address, { width = 1440 } = {}) => {
    const page = await browser.page({ as: who?.email ?? `guest-${id}`, cookies: who?.cookies ?? [], width });
    pages.push(page);
    if (address) await page.go(address);
    return page;
  };

  /** A request of its own (request.mjs). No JSON answer may show somebody another person's account id or address. */
  const request = async (who, address, options) => {
    const answer = await sendRequest(SITE_URL, who, address, options);
    if (answer.json) for (const other of people) if (other !== who) for (const secret of [other.id, other.email]) assert(!answer.text.includes(secret), `${address} gives away an account id or e-mail address.`);
    return answer;
  };

  const step = async (what, check) => {
    const from = Date.now();
    steps += 1;
    try {
      const result = await check();
      const problems = pages.flatMap((page) => page.problems()).filter((problem) => !fine.some((pattern) => pattern.test(problem)));
      assert(!problems.length, `The browser reported: ${problems.slice(0, 3).join(" | ")}`);
      const undecided = (await Promise.all(pages.map((page) => page.looks().catch(() => [])))).flat();
      assert(!undecided.length, `Which style file is loaded last decides here, so give one of them more weight: ${undecided.slice(0, 3).join(" | ")}`);
      console.log(`ok    ${name}: ${what} (${seconds(from)})`);
      return result;
    } catch (error) {
      mkdirSync(PICTURES, { recursive: true });
      const shots = await Promise.all(pages.map(async (page, index) => { const file = path.join(PICTURES, `${name}-${index + 1}.webp`); return page.shot(file).then(() => file, () => null); }));
      throw new Error(`${what}\n${error.message}\nPictures: ${shots.filter(Boolean).join(", ") || "none"}`, { cause: error });
    }
  };

  try {
    const supabase = { key: keys.PUBLISHABLE_KEY, url: keys.API_URL };
    await run({ assert, cast, clock, db, fine: (...patterns) => fine.push(...patterns), id, isBuilt, open, request, step, supabase });
    assert(steps, "This walk has no steps.");
  } finally {
    await Promise.all(pages.map((page) => page.close().catch(() => {})));
  }
}

/** The running local site, or a fresh one for as long as this takes. */
async function openSite() {
  if (await siteIsRunning()) return null;
  console.log("Starting the site.");
  const started = Date.now();
  let printed = "";
  const child = startSite(keys, ["ignore", "pipe", "pipe"]);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { printed = (printed + chunk).slice(-3000); });
  while (!(await fetch(SITE_URL).then(() => true, () => false))) {
    if (child.exitCode !== null || Date.now() - started > 120_000) throw new Error(`The site did not start. It said:\n${printed}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return child;
}

function seconds(from) {
  return `${((Date.now() - from) / 1000).toFixed(1)}s`;
}

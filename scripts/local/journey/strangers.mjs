import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const title = "Strangers";

const APP = path.resolve("apps/web/app");
const NOBODY = "00000000-0000-4000-8000-000000000001";

/** Pages for guests. Two of them send people on who came without a reason. Every other page asks for a login first. */
const FOR_GUESTS = [
  "/", "/auth/confirm", "/forgot-password", "/forgot-password/verify", "/how-it-works", "/login", "/pricing", "/privacy", "/reset-password", "/signup", "/signup/verify", "/terms", "/unsubscribe",
];
/** Only there while something is sold, so while the site has Stripe. */
const SOLD = "/pricing";

/** Routes a stranger may use, and what they answer to a request without content. Every other route has to refuse. */
const forEverybody = (isBuilt) => ({
  "GET /api/areas": 200, // names of places
  "GET /api/areas/[slug]/outline/[version]": 404, // and their shapes
  "GET /api/areas/picture": 404, // the same from above, for the cards
  "GET /api/notifications/preview": isBuilt ? 404 : 200, // what our mails look like, only while developing
  "GET /api/search": 200, // the few buyers a guest may see, and how many there are
  "GET /api/unsubscribe": 303,
  "GET /auth/callback": 307, // old links in mails lead to the page that takes a code
  "GET /login/again": 307, // to the login, for whoever was logged out elsewhere
  "GET /logout": 307, // to the map, and it logs nobody out
  "GET /signup/verify/state": 200, // whether the sign-up this browser began is confirmed
  "POST /api/search/place": 400, // which place an address lies in
  "POST /api/unsubscribe": [400, 404],
  "POST /logout": [303, 307],
});

/** The permission is a secret inside the request and not the cookie, so it does not matter which site sends it. */
const BY_SECRET = ["POST /api/maintenance/run", "POST /api/stripe/webhook", "POST /api/unsubscribe"];

/** Finds every page and route by itself, so a new one cannot be forgotten. */
export default async function walk({ assert, cast, isBuilt, request, step, supabase }) {
  const { pages, routes } = addresses();
  const answers = forEverybody(isBuilt);

  await step(`${pages.length} pages: open to guests on purpose, or the login first`, () => together(pages, async (page) => {
    const guest = FOR_GUESTS.includes(page);
    const { headers } = await request(null, page, { expect: page === SOLD ? [200, 404] : guest ? [200, 307] : 307 });
    const to = headers.get("location")?.replace(/^https?:\/\/[^/]+/, "");
    if (guest) assert(!to || FOR_GUESTS.includes(to.split("?")[0]), `${page} sends a guest to ${to}.`);
    else {
      assert.equal(to, `/login?next=${encodeURIComponent(page)}`);
      assert.match(headers.get("x-robots-tag") ?? "", /noindex/, `${page} may be listed by search engines.`);
    }
    assert.match(headers.get("content-security-policy") ?? "", /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/, `${page} lets foreign scripts run.`);
    for (const [name, value] of [["cache-control", /no-store/], ["x-content-type-options", /nosniff/], ["x-frame-options", /DENY/]]) {
      assert.match(headers.get(name) ?? "", value, `${page} is sent without ${name}.`);
    }
  }));

  // The proxy lets forms through, because their action answers for itself. The page around it must not come along.
  const closed = pages.filter((page) => !FOR_GUESTS.includes(page));
  await step(`${closed.length} pages behind the login: a form sent there brings nothing either`, () => together(closed, async (page) => {
    const { text } = await request(null, page, { body: [], expect: [404, 409], headers: { "Next-Action": "00".repeat(21) } });
    assert(text.length < 100, `${page} answers a form without a login with ${text.length} characters.`);
  }));

  await step("every script belongs to its page, and the next page has another key", async () => {
    const keys = await Promise.all([1, 2].map(async () => {
      const { headers, text } = await request(null, "/login");
      const key = headers.get("content-security-policy").match(/'nonce-([^']+)'/)[1];
      const scripts = [...text.matchAll(/<script\b([^>]*)>/g)].map(([, attributes]) => attributes);
      assert(scripts.length && scripts.every((attributes) => attributes.includes(`nonce="${key}"`)), "A script has no key.");
      return key;
    }));
    assert.notEqual(keys[0], keys[1]);
  });

  await step(`${routes.length} routes: nothing for a stranger`, () => together(routes, async ({ address, method, name }) => {
    const { headers } = await request(null, address, { body: method === "GET" ? undefined : {}, expect: answers[name] ?? [303, 307, 401], method });
    if (answers[name]) return;
    if (headers.has("location")) assert.match(headers.get("location"), /\/login\?next=/);
    assert.match(headers.get("cache-control") ?? "", /no-store/, `${name} may be kept by a cache.`);
  }));

  if (!cast) return; // A live site: nobody is made up there (scripts/smoke.mjs).
  await step("Supabase itself signs nobody up, lets nobody in and sends no mail past this site, whether there is an account or not", async () => {
    const { email } = await cast.newcomer("BUYER");
    const password = "seven green doors";
    for (const [path, more] of [["otp", { create_user: false }], ["magiclink"], ["recover"], ["resend", { type: "signup" }], ["signup", { password }], ["token?grant_type=password", { password }]]) {
      const answers = await Promise.all([email, "nobody@liber.test"].map(async (address) => {
        const answer = await fetch(`${supabase.url}/auth/v1/${path}`, {
          body: JSON.stringify({ email: address, ...more }), headers: { apikey: supabase.key, "Content-Type": "application/json" }, method: "POST",
        });
        return `${answer.status} ${(await answer.json()).error_code}`;
      }));
      assert.deepEqual(answers, ["400 captcha_failed", "400 captcha_failed"], `Supabase answers a stranger at /${path}.`);
    }
  });

  const changing = routes.filter(({ method, name }) => method !== "GET" && !BY_SECRET.includes(name));
  await step(`${changing.length} routes that change something: nothing when another site sends it for somebody signed in`, async () => {
    const visitor = await cast.newcomer("BUYER");
    await together(changing, async ({ address, method }) => {
      for (const origin of ["https://evil.example", null]) await request(visitor, address, { body: {}, expect: 403, method, origin });
    });
  });
}

/** The addresses behind the files in app/. A part in brackets stands for an id: nobody has this one. */
function addresses() {
  const pages = [];
  const routes = [];
  for (const entry of readdirSync(APP, { recursive: true, withFileTypes: true })) {
    if (!["page.tsx", "route.ts"].includes(entry.name)) continue;
    const parts = path.relative(APP, entry.parentPath).split(path.sep).filter(Boolean);
    if (parts.some((part) => part.startsWith("@"))) continue; // the same pages again, over the map
    const named = `/${parts.filter((part) => !/^\(.*\)$/.test(part)).join("/")}`;
    const address = named.replaceAll(/\[[^\]]+\]/g, NOBODY);
    if (entry.name === "page.tsx") pages.push(address);
    else {
      const source = readFileSync(path.join(entry.parentPath, entry.name), "utf8");
      for (const [, method] of source.matchAll(/^export (?:const|async function|function) (DELETE|GET|PATCH|POST|PUT)\b/gm)) routes.push({ address, method, name: `${method} ${named}` });
    }
  }
  return { pages, routes };
}

/** A few at a time, and every failure in one message. */
async function together(list, check) {
  const queue = [...list];
  const failures = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await check(item).catch((error) => failures.push(error.message));
  }));
  if (failures.length) throw new Error(failures.join("\n"));
}

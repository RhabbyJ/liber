import assert from "node:assert/strict";
import { test } from "node:test";
import { authProblems, databaseProblems, migrationProblems, settingsProblems, siteProblems } from "./readiness.mjs";

const key = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.x`;
const enough = {
  AUTH_RATE_LIMIT_PEPPER: "p".repeat(32), DATABASE_URL: "postgresql://a:b@localhost/liber", DIRECT_URL: "postgresql://a:b@localhost/liber",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
};
const all = {
  ...enough, MELISSA_LICENSE_KEY: "x", CRON_SECRET: "c".repeat(32), LIBER_SUPPORT_EMAIL: "help@liber.example", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.x",
  LIBER_LOI_V1_COHORT_USER_IDS: "*", LIBER_LOI_V1_ENABLED: "true", LIBER_MESSAGING_V1_COHORT_USER_IDS: "*", LIBER_MESSAGING_V1_ENABLED: "true",
  RESEND_API_KEY: "x", RESEND_FROM_EMAIL: "LiberDoor <hello@liber.example>", SITE_URL: "https://liber.example",
  STRIPE_SECRET_KEY: ["sk", "live", "x"].join("_"), STRIPE_WEBHOOK_SECRET: "whsec_x",
};
const names = (problems) => problems.map((problem) => problem.split(" ")[0]);

test("a computer needs little to run LiberDoor, the public needs everything", () => {
  assert.deepEqual(settingsProblems(enough), []);
  assert.deepEqual(names(settingsProblems({})), ["DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "AUTH_RATE_LIMIT_PEPPER"]);
  assert.deepEqual(settingsProblems(all, { launch: true }), []);
  assert.deepEqual(names(settingsProblems(enough, { launch: true })), ["SITE_URL", "CRON_SECRET", "NEXT_PUBLIC_MAPBOX_TOKEN", "MELISSA_LICENSE_KEY", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "LIBER_SUPPORT_EMAIL", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "LIBER_MESSAGING_V1_ENABLED", "LIBER_LOI_V1_ENABLED"]);
});

test("values that cannot work are named, never shown", () => {
  const wrong = (changes, options) => settingsProblems({ ...all, ...changes }, options);
  assert.deepEqual(names(wrong({ AUTH_RATE_LIMIT_PEPPER: "too short", CRON_SECRET: "too short", DATABASE_URL: "mysql://x", DIRECT_URL: "not an address" })), ["DATABASE_URL", "DIRECT_URL", "AUTH_RATE_LIMIT_PEPPER", "CRON_SECRET"]);
  assert.doesNotMatch(wrong({ CRON_SECRET: "placeholder-short" }).join(), /placeholder-short/);
  // Swapped keys would hand every visitor the key to everything.
  assert.deepEqual(names(wrong({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_x", SUPABASE_SERVICE_ROLE_KEY: "sb_publishable_x" })), ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
  assert.deepEqual(wrong({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key("anon"), SUPABASE_SERVICE_ROLE_KEY: key("service_role") }), []);
  assert.deepEqual(names(wrong({ SUPABASE_SERVICE_ROLE_KEY: key("service_role") }, { launch: true })), ["SUPABASE_SERVICE_ROLE_KEY"]);
  assert.deepEqual(names(wrong({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key("service_role") })), ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]);
  for (const SITE_URL of ["http://liber.example", "https://liber.example/path", "https://user@liber.example", "liber.example"]) assert.deepEqual(names(wrong({ SITE_URL })), ["SITE_URL"], SITE_URL);
  assert.deepEqual(wrong({ SITE_URL: "http://localhost:3004" }), []);
  assert.deepEqual(names(wrong({ SITE_URL: "http://localhost:3004" }, { launch: true })), ["SITE_URL"]);
  assert.deepEqual(names(settingsProblems({ ...enough, RESEND_API_KEY: "x" })), ["RESEND_API_KEY"]);
  assert.deepEqual(names(wrong({ LIBER_SUPPORT_EMAIL: "LiberDoor Help <help@liber.example>" })), ["LIBER_SUPPORT_EMAIL"]);
});

test("messages and letters are on for everybody or for a list of accounts", () => {
  const people = [1, 2].map((n) => `00000000-0000-4000-8000-00000000000${n}`).join(", ");
  for (const list of ["*", people]) assert.deepEqual(settingsProblems({ ...enough, LIBER_LOI_V1_COHORT_USER_IDS: list, LIBER_LOI_V1_ENABLED: "true" }), []);
  for (const list of ["", "*,*", "somebody", people.split(",")[0]]) {
    assert.deepEqual(names(settingsProblems({ ...enough, LIBER_MESSAGING_V1_COHORT_USER_IDS: list, LIBER_MESSAGING_V1_ENABLED: "true" })), ["LIBER_MESSAGING_V1_COHORT_USER_IDS"], list);
  }
});

test("a switch that does not switch anything on is named, and at the launch one that is off", () => {
  assert.deepEqual(settingsProblems({ ...enough, LIBER_LOI_V1_ENABLED: "false" }), []);
  assert.deepEqual(names(settingsProblems({ ...enough, LIBER_LOI_V1_ENABLED: "1" })), ["LIBER_LOI_V1_ENABLED"]);
  assert.deepEqual(names(settingsProblems({ ...all, LIBER_MESSAGING_V1_ENABLED: "false" }, { launch: true })), ["LIBER_MESSAGING_V1_ENABLED"]);
});

test("nothing that opens LiberDoor for testing may be on when the public comes in", () => {
  const testing = { ...all, LIBER_PRODUCTION_TESTING_MODE: "enabled-until-launch" };
  assert.deepEqual(settingsProblems(testing), []);
  assert.deepEqual(names(settingsProblems(testing, { launch: true })), ["LIBER_PRODUCTION_TESTING_MODE"]);
});

test("the site itself says whether testing mode is on, whatever the settings here say", async () => {
  const site = (robots) => async () => new Response(robots);
  assert.deepEqual(await siteProblems(all, site("User-Agent: *\nAllow: /\nDisallow: /account\nDisallow: /admin\n\nSitemap: https://liber.example/sitemap.xml\n")), []);
  assert.match((await siteProblems(all, site("User-Agent: *\nDisallow: /\n"))).join(), /^Testing mode is on/);
  assert.match((await siteProblems(all, site("<h1>Not found</h1>"))).join(), /does not answer/);
});

test("nobody signs up, logs in, has mails sent or reaches the database past the site", async () => {
  const supabase = (confirmed, refusal, table = 401) => async (address) => (address.includes("/rest/v1/")
    ? new Response("[]", { status: table }) : Response.json(address.endsWith("/settings") ? { mailer_autoconfirm: !confirmed } : { error_code: refusal }));
  assert.deepEqual(await authProblems(enough, supabase(true, "captcha_failed")), []);
  assert.match((await authProblems(enough, supabase(true, "invalid_credentials"))).join(), /^Supabase's bot check is off/);
  assert.match((await authProblems(enough, supabase(false, "captcha_failed"))).join(), /"Confirm email"/);
  assert.match((await authProblems(enough, supabase(true, "captcha_failed", 200))).join(), /^Strangers reach the database/);
});

test("the migrations of a database are the ones in the repository, all of them and unchanged", () => {
  const files = new Map([["1_first", "aaa"], ["2_second", "bbb"]]);
  const row = (name, checksum, more = {}) => ({ checksum, finished_at: new Date(), migration_name: name, rolled_back_at: null, ...more });
  const both = [row("1_first", "aaa"), row("2_second", "bbb")];
  assert.deepEqual(migrationProblems(files, both), []);
  assert.deepEqual(migrationProblems(files, [both[0], row("2_second", "bbb", { finished_at: null, rolled_back_at: new Date() }), both[1]]), []);
  assert.match(migrationProblems(files, both.slice(0, 1))[0], /still to be applied: 2_second/);
  assert.match(migrationProblems(files, [both[0], row("2_second", "bbb", { rolled_back_at: new Date() })])[0], /still to be applied: 2_second/);
  assert.match(migrationProblems(files, [both[0], row("2_second", "bbb", { finished_at: null })])[0], /did not finish: 2_second/);
  assert.match(migrationProblems(files, [both[0], row("2_second", "changed")])[0], /changed in the repository after being applied: 2_second/);
  assert.match(migrationProblems(files, [...both, row("3_third", "ccc")])[0], /in the database but not in the repository: 3_third/);
  // Production has this one with other comments than the file.
  const avatar = "20260707000009_add_avatar_variant";
  assert.deepEqual(migrationProblems(new Map([[avatar, "aaa"]]), [row(avatar, "14b7876154c7f480d2d4d481edfed2ce0a74f70cc99065b58c7e585af7a38004")]), []);
});

test("a database without the current migrations is not asked for more", async () => {
  const asked = [];
  const client = { query: async (sql) => { asked.push(sql); return { rows: [] }; } };
  assert.match((await databaseProblems(client, { launch: true }))[0], /still to be applied/);
  assert.equal(asked.length, 1);
});

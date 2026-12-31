// Is everything in place? Prints what is missing and never prints a value.
//
//   npm run readiness                 the settings LiberDoor cannot run without
//   npm run readiness -- --database   and the database: its migrations, what browsers can reach, the clock
//   npm run readiness -- --launch     and everything that has to be true before the public may come in
//
// Settings are read from the environment and from .env. The database is only read.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import pg from "pg";
import { cleanEmail } from "../packages/validators/src/account.ts";
import { BASELINE, writeBaseline } from "./generate-current-baseline.mjs";

const PRISMA = fileURLToPath(new URL("../packages/db/prisma/", import.meta.url));
/** Applied to production with other comments than the file in the repository has. The SQL is the same. */
const ALSO_APPLIED_AS = {
  "20260707000009_add_avatar_variant": "14b7876154c7f480d2d4d481edfed2ce0a74f70cc99065b58c7e585af7a38004",
  // The same files with Windows line endings.
  "20260709000013_add_markets_and_buyer_service_area_slugs": "5f2ae65d6bfacd6df8a755a9e756ed4514cb429dd74481e3e131ad6f3dca8ef7",
  "20260709000014_add_search_rollup_relation_type": "7470d05f1d7198732a1b4180d8c6ccf64219935dfd179c6171ae28bd5f2f3b32",
  "20260709000015_canonical_service_area_cutover": "dd7f3294a73f149703572456798847e9764c2cd1df3e83c8ca17c7dd593b770e",
  "20260709000016_harden_auth_identity_ownership": "2ca7d549a6d297329ca1ecb3fa644d2b1be0dc54ac9b295e0b96c646d8473bd9",
};

/** The one policy that lets a browser hear something. */
const HINTS = "People receive their own hints";

const address = (...protocols) => (value) => {
  try {
    return protocols.includes(new URL(value).protocol) ? null : `has to begin with ${protocols.join(" or ")}//.`;
  } catch {
    return "is not an address.";
  }
};
const long = (value) => (value.length >= 32 ? null : "needs at least 32 characters.");
/** Supabase keys are named by their beginning. The older ones are tokens that carry a role. */
const supabaseKey = (prefix, role, problem) => (value) => (value.startsWith(prefix) || roleOf(value) === role ? null : problem);
/** Only with a newer one does Supabase believe us which visitor it is. With an older one all visitors share the limits of our server. */
const secretKey = (value, { launch }) => supabaseKey("sb_secret_", "service_role", "is not the secret key.")(value)
  ?? (launch && !value.startsWith("sb_secret_") ? "has to be a key that begins with sb_secret_, or Supabase counts all visitors as one." : null);

/** A test key takes no real money and checks no real ID. */
const stripeKey = (value, { launch }) => (!/^(sk|rk)_(live|test)_/.test(value) ? "is not a secret or restricted key."
  : launch && value.includes("_test_") ? "is a test key: it takes no real money and checks no real ID." : null);

/** `launch`: only has to be there when the public may come in. `optional`: LiberDoor runs without it. */
const SETTINGS = {
  DATABASE_URL: { check: address("postgres:", "postgresql:"), use: "The database, through its pool" },
  DIRECT_URL: { check: address("postgres:", "postgresql:"), use: "The database itself, for migrations" },
  NEXT_PUBLIC_SUPABASE_URL: { check: address("https:", "http:"), use: "Supabase" },
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: { check: supabaseKey("sb_publishable_", "anon", "is not the key for browsers. Every visitor can read it: never put the secret one here."), use: "Supabase, for browsers" },
  SUPABASE_SERVICE_ROLE_KEY: { check: secretKey, use: "Supabase, for accounts and files" },
  AUTH_RATE_LIMIT_PEPPER: { check: long, use: "Hides addresses in the counters behind every limit" },
  SITE_URL: { check: origin, launch: true, use: "The address in mails" },
  CRON_SECRET: { check: long, launch: true, use: "Lets the clock in" },
  NEXT_PUBLIC_MAPBOX_TOKEN: { launch: true, use: "The map and address search" },
  MAPBOX_LOOKUP_TOKEN: { optional: true, use: "Address search with a key of its own, so that the map's can be tied to the site's address" },
  MELISSA_LICENSE_KEY: { launch: true, use: "Facts about a home and its recorded owner, by its address" },
  RESEND_API_KEY: { launch: true, use: "Sending mail" },
  RESEND_FROM_EMAIL: { launch: true, use: "The sender of mail" },
  LIBER_SUPPORT_EMAIL: { check: (value) => (cleanEmail(value) ? null : "has to be a plain address, like help@liber.example."), launch: true, use: "Where people reach a person" },
  STRIPE_SECRET_KEY: { check: stripeKey, launch: true, use: "Paying for and doing ID checks" },
  STRIPE_WEBHOOK_SECRET: { check: (value) => (value.startsWith("whsec_") ? null : "has to begin with whsec_."), launch: true, use: "Lets Stripe tell us about payments and ID checks" },
  LIBER_ID_CHECK_PRICE: { check: (value) => (/^\d{1,3}(\.\d{2})?$/.test(value) && Number(value) >= 0.5 ? null : "has to be dollars, like 19 or 19.50."), optional: true, use: "What an ID check costs, instead of $19" },
  SENTRY_DSN: { optional: true, use: "Reports of errors" },
};

export function settingsProblems(env, { launch = false } = {}) {
  const valueOf = (name) => env[name]?.trim() ?? "";
  const problems = [];
  for (const [name, { check, launch: later, optional, use }] of Object.entries(SETTINGS)) {
    const value = valueOf(name);
    if (!value) {
      if (!optional && (launch || !later)) problems.push(`${name} is missing. ${use}.`);
    } else {
      const problem = check?.(value, { launch });
      if (problem) problems.push(`${name} ${problem}`);
    }
  }
  if (Boolean(valueOf("RESEND_API_KEY")) !== Boolean(valueOf("RESEND_FROM_EMAIL")) && !launch) problems.push("RESEND_API_KEY and RESEND_FROM_EMAIL only work together.");
  if (Boolean(valueOf("STRIPE_SECRET_KEY")) !== Boolean(valueOf("STRIPE_WEBHOOK_SECRET")) && !launch) problems.push("STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET only work together.");
  for (const [feature, off] of [["MESSAGING", "nobody can answer an invite"], ["LOI", "nobody can write a letter of intent"]]) {
    const isOn = valueOf(`LIBER_${feature}_V1_ENABLED`).toLowerCase();
    if (isOn !== "true") {
      if (launch || !["", "false"].includes(isOn)) problems.push(`LIBER_${feature}_V1_ENABLED is not "true", so ${off}.`);
      continue;
    }
    const people = valueOf(`LIBER_${feature}_V1_COHORT_USER_IDS`).split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
    const list = people.length > 1 && people.every((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id));
    if (!list && people.join() !== "*") problems.push(`LIBER_${feature}_V1_COHORT_USER_IDS is "*" for everybody or a list of account ids. With anything else nobody can use it.`);
  }
  if (launch) {
    if (valueOf("LIBER_PRODUCTION_TESTING_MODE")) problems.push("LIBER_PRODUCTION_TESTING_MODE is for testing and has to go.");
  }
  return problems;
}

/** Compares the migrations in the repository with the ones a database says it has: what differs, by name. */
export function compareMigrations(files, rows) {
  const applied = new Map(rows.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => [row.migration_name, row.checksum]));
  const stuck = rows.filter((row) => !row.finished_at && !row.rolled_back_at).map((row) => row.migration_name);
  const missing = [...files.keys()].filter((name) => !applied.has(name) && !stuck.includes(name));
  const edited = [...applied].filter(([name, checksum]) => files.has(name) && checksum !== files.get(name) && checksum !== ALSO_APPLIED_AS[name]).map(([name]) => name);
  const unknown = [...applied.keys()].filter((name) => !files.has(name));
  return { edited, missing, stuck, unknown };
}

export function migrationProblems(files, rows) {
  const { edited, missing, stuck, unknown } = compareMigrations(files, rows);
  return [
    ["did not finish", stuck], ["still to be applied", missing], ["changed in the repository after being applied", edited], ["in the database but not in the repository", unknown],
  ].filter(([, names]) => names.length).map(([what, names]) => `Migrations ${what}: ${names.join(", ")}.`);
}

export function migrationFiles(folder) {
  return new Map(readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort()
    .map((name) => [name, createHash("sha256").update(readFileSync(path.join(folder, name, "migration.sql"))).digest("hex")]));
}

export async function databaseProblems(client, { launch = false } = {}) {
  const { rows } = await client.query("SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations");
  const isNew = rows.some((row) => row.migration_name === BASELINE);
  const problems = migrationProblems(migrationFiles(isNew ? writeBaseline() : path.join(PRISMA, "migrations")), rows);
  // Everything below reads tables that only the current migrations make.
  if (problems.length) return problems;

  const { rows: [is] } = await client.query(`
    SELECT
      (SELECT count(*)::int FROM storage.buckets WHERE id IN ('property-images', 'verification-documents') AND NOT public) AS private_buckets,
      (SELECT array_agg(id ORDER BY id) FROM storage.buckets WHERE public) AS public_buckets,
      (SELECT count(*)::int FROM pg_policies WHERE schemaname IN ('public', 'storage')) AS policies,
      -- The only thing a browser asks Supabase for by itself: its own person's hints.
      (SELECT array_agg(policyname::text ORDER BY policyname) FROM pg_policies WHERE schemaname = 'realtime') AS hint_policies,
      (SELECT array_agg(relname::text ORDER BY relname) FROM pg_class relation WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE objid = relation.oid AND deptype = 'e')) AS unguarded_tables,
      (SELECT array_agg(DISTINCT nspname::text) FROM pg_namespace CROSS JOIN (VALUES ('anon'), ('authenticated')) AS role(name)
        WHERE nspname IN ('public', 'app_private', 'geography_admin') AND has_schema_privilege(role.name, pg_namespace.oid, 'USAGE')) AS open_schemas,
      (SELECT array_agg(DISTINCT relation.relname::text) FROM pg_class relation CROSS JOIN (VALUES ('anon'), ('authenticated')) AS role(name)
        WHERE relation.relnamespace = 'public'::regnamespace AND relation.relkind IN ('r', 'p', 'v', 'm', 'S')
          AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE objid = relation.oid AND deptype = 'e')
          AND has_table_privilege(role.name, relation.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')) AS open_tables,
      (SELECT count(*)::int FROM public.service_areas area JOIN public.markets market ON market.id = area.market_id WHERE area.active AND market.active) AS areas,
      (SELECT max("startedAt") > now() - interval '5 minutes' FROM public."JobRun") AS clock_runs`);
  if (is.private_buckets !== 2) problems.push("The storage buckets property-images and verification-documents have to exist and be private.");
  if (is.public_buckets) problems.push(`Whatever lies in the storage bucket ${is.public_buckets.join(" and ")} opens for anybody who has its address. Make it private.`);
  if (is.policies || is.open_tables) problems.push(`Browsers may not reach tables or files by themselves, but ${is.open_tables ? `can reach ${is.open_tables.join(", ")}` : "there are policies that let them"}.`);
  if (is.unguarded_tables) problems.push(`Row security is off on ${is.unguarded_tables.join(", ")}.`);
  if (is.open_schemas) problems.push(`Browsers may use the schema ${is.open_schemas.join(" and ")}, which is only for the server.`);
  if (is.hint_policies?.join() !== HINTS) problems.push(`Realtime has other policies than the one that gives people their own hints: ${is.hint_policies?.join(", ") ?? "none"}.`);
  if (!is.areas) problems.push("There is no open area, so buyers cannot say where they want to live.");
  if (!is.clock_runs) problems.push("The clock is not running: no job has started in the last five minutes.");
  // A run without an end was cut off after 90 seconds. What failed is tried again soon, so older failures belong to jobs that are gone.
  const { rows: failing } = await client.query(`
    SELECT job, coalesce(error, 'It was cut off before it finished.') AS error FROM (
      SELECT DISTINCT ON (job) job, ok, error, "startedAt", "finishedAt" FROM public."JobRun" WHERE "startedAt" > now() - interval '2 days' ORDER BY job, "startedAt" DESC
    ) last WHERE NOT ok OR ("finishedAt" IS NULL AND "startedAt" < now() - interval '90 seconds') ORDER BY job`);
  for (const { error, job } of failing) problems.push(`The job "${job}" failed the last time it ran: ${error}`);

  if (launch) {
    // While testing mode is on everybody is an admin, so an approval says nothing by itself: what counts is who gave it. A tester
    // is whoever got the role that way and was not chosen since, as in apps/web/server/admin/test-admins.ts.
    const { rows: [left] } = await client.query(`
      WITH tester AS (
        SELECT id FROM (
          SELECT DISTINCT ON ("targetId") "targetId" AS id, action FROM public."AdminAuditLog"
          WHERE "targetType" = 'user' AND metadata->>'admin' IS DISTINCT FROM 'false'
            AND action IN ('testing_mode.access_granted', 'admin_role_preview_self_grant', 'admin.added', 'admin.kept')
          ORDER BY "targetId", "createdAt" DESC, "AdminAuditLog".id DESC
        ) newest WHERE action NOT IN ('admin.added', 'admin.kept')
      ), approval AS (
        SELECT 'homes' AS what, home."ownerUserId" AS receiver, (
          SELECT decision."reviewerUserId" FROM public."PropertyVerificationDecision" decision
          WHERE decision."propertyId" = home.id AND decision."propertyIdentityVersion" = home."identityVersion" ORDER BY decision."reviewedAt" DESC LIMIT 1
        ) AS giver FROM public."SellerProperty" home WHERE home."ownershipVerificationStatus" = 'APPROVED'
          -- Without a reviewer: the seller's checked ID named the owner in county records.
          AND NOT EXISTS (SELECT 1 FROM public."PropertyVerificationDecision" matched WHERE matched."propertyId" = home.id
            AND matched."propertyIdentityVersion" = home."identityVersion" AND matched."reviewerUserId" IS NULL)
        UNION ALL SELECT 'homes', "ownerUserId", NULL FROM public."SellerProperty" WHERE "testApprovedVersion" IS NOT NULL AND "ownershipVerificationStatus" <> 'APPROVED'
        UNION ALL SELECT 'badges', profile."userId", CASE WHEN NOT badge."isTest" THEN badge."grantedByUserId" END
          FROM public."BuyerBadge" badge JOIN public."BuyerProfile" profile ON profile.id = badge."buyerProfileId" WHERE badge.status = 'ACTIVE'
          -- Stripe checked the ID, with its real keys.
          AND NOT (badge."badgeType" = 'VERIFIED_IDENTITY' AND badge.source = 'Stripe Identity' AND EXISTS (
            SELECT 1 FROM public."IdentityCheck" checked WHERE checked."userId" = profile."userId" AND checked."isLive" AND checked.status = 'VERIFIED'))
        UNION ALL SELECT 'sellers', "userId", CASE WHEN "reviewedAt" IS NOT NULL THEN "reviewedByUserId" END FROM public."SellerAccess" access WHERE status = 'APPROVED'
          AND NOT (access."reviewedAt" IS NOT NULL AND access."reviewedByUserId" IS NULL AND EXISTS (
            SELECT 1 FROM public."PropertyVerificationDecision" matched JOIN public."SellerProperty" home ON home.id = matched."propertyId"
            WHERE home."ownerUserId" = access."userId" AND matched."reviewerUserId" IS NULL))
      ), unchecked AS (
        SELECT what FROM approval WHERE giver IS NULL OR giver = receiver OR giver::text IN (SELECT id FROM tester)
      )
      SELECT
        (SELECT count(*)::int FROM unchecked WHERE what = 'homes') AS "homes that no real admin has approved",
        (SELECT count(*)::int FROM unchecked WHERE what = 'badges') AS "badges that no real admin has given",
        (SELECT count(*)::int FROM unchecked WHERE what = 'sellers') AS "sellers that no real admin has approved",
        (SELECT count(*)::int FROM public."User" WHERE email LIKE '%@example.com') AS "made-up accounts",
        (SELECT count(*)::int FROM public."User" WHERE 'ADMIN' = ANY(roles) AND id::text IN (SELECT id FROM tester)) AS "admins that testing mode made"`);
    for (const [what, count] of Object.entries(left)) if (count) problems.push(`Left over from testing: ${count} ${what}.`);
  }
  return problems;
}

/** How Supabase treats somebody who goes past this site with the public key. It is only asked: about an address nobody can have, and for a row of a table that holds nothing of ours. */
export async function authProblems(env, ask = fetch) {
  const headers = { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" };
  const request = (path, options) => ask(`${env.NEXT_PUBLIC_SUPABASE_URL}/${path}`, { headers, signal: AbortSignal.timeout(10_000), ...options });
  const answer = async (path, options) => (await request(`auth/v1/${path}`, options)).json();
  const [settings, login, table] = await Promise.all([
    answer("settings"), answer("token?grant_type=password", { body: JSON.stringify({ email: "nobody@liber.invalid", password: "nothing" }), method: "POST" }),
    request("rest/v1/spatial_ref_sys?select=srid&limit=1"),
  ]);
  const problems = [];
  if (table.ok) problems.push("Strangers reach the database through Supabase's Data API and can empty a table that LiberDoor needs. Nothing here uses the Data API: turn it off.");
  if (settings.mailer_autoconfirm !== false) problems.push("Supabase takes every email address without asking its mailbox. Turn \"Confirm email\" on.");
  if (login.error_code !== "captcha_failed") problems.push("Supabase's bot check is off, so strangers can try passwords, have mails sent and find out who has an account, past this site and its limits.");
  return problems;
}

/** What the site itself says. While testing mode is on it asks every search engine to stay out of all of it. */
export async function siteProblems(env, ask = fetch) {
  const robots = await (await ask(new URL("/robots.txt", env.SITE_URL), { signal: AbortSignal.timeout(10_000) })).text();
  if (!/^sitemap:/im.test(robots) && !/^disallow:/im.test(robots)) return ["The site does not answer with its robots.txt."];
  return /^disallow: \/\s*$/im.test(robots) ? ["Testing mode is on at the site: everybody who signs up becomes an admin. LIBER_PRODUCTION_TESTING_MODE has to go there."] : [];
}

/** Only https, except for a site on this computer. */
function origin(value, { launch }) {
  try {
    const url = new URL(value);
    if (url.origin !== value.replace(/\/$/, "")) return "has to be an origin only, like https://liber.example.";
    return url.protocol === "https:" || (!launch && ["127.0.0.1", "localhost"].includes(url.hostname)) ? null : "has to begin with https://.";
  } catch {
    return "is not an address.";
  }
}

function roleOf(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).role;
  } catch {
    return undefined;
  }
}

async function main() {
  const known = ["--database", "--launch"];
  const options = process.argv.slice(2);
  if (options.some((option) => !known.includes(option))) throw new Error(`Usage: npm run readiness -- [${known.join(" | ")}]`);
  const launch = options.includes("--launch");
  const env = { ...(existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {}), ...process.env };

  const problems = settingsProblems(env, { launch });
  if (launch || options.includes("--database")) {
    const client = new pg.Client({ connectionString: env.DIRECT_URL, connectionTimeoutMillis: 10_000, options: "-c default_transaction_read_only=on" });
    try {
      await client.connect();
      problems.push(...await databaseProblems(client, { launch }));
    } catch (error) {
      problems.push(`The database could not be checked (${error.code ?? error.name}).`);
    } finally {
      await client.end().catch(() => {});
    }
  }
  if (launch) {
    problems.push(...await authProblems(env).catch(() => ["Supabase could not be asked."]));
    problems.push(...await siteProblems(env).catch(() => ["The site could not be asked."]));
  }
  for (const problem of problems) console.log(`- ${problem}`);
  console.log(problems.length ? `\nNot ready: ${problems.length} to fix.` : "Ready.");
  process.exitCode = problems.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();

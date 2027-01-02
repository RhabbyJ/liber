// LiberDoor on this computer only: a real Supabase (Auth, Postgres, Storage, Realtime) in Docker,
// the current schema, the real Los Angeles areas and labelled test people.
// Every address here is this machine and nothing can override it, so it never reaches production.
//
//   npm run dev                    start everything and run the site on http://localhost:3004
//   npm run dev -- --built         the production build on the same data, on http://localhost:3005: as it goes live, and as fast
//   npm run journey                people use the site in real browsers
//   ID_CHECKS=1 npm run dev        the same with paid ID checks: scripts/local/stripe.mjs stands in for Stripe
//   npm run dev -- run <command>   run any command against the local database
//   npm run dev -- code            the login code that admin@liber.test is asked for after the password
//   npm run dev -- reset           wipe the local data and seed it again
//   npm run dev -- stop            stop the containers and keep the data
//
// A second checkout beside this one takes a port of its own, LOCAL_PORT=3006 for example, and shares the data.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { gunzipSync } from "node:zlib";
import pg from "pg";
import { writeBaseline } from "../generate-current-baseline.mjs";
import { compareMigrations, migrationFiles } from "../readiness.mjs";
import { loginCode } from "./login-code.mjs";
import { seedPeople } from "./people.mjs";
import { startStripe, STRIPE_ENVIRONMENT } from "./stripe.mjs";

export const DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
/** The development server, or the production build beside it: one word on the command line, for every script in this folder. */
export const BUILT = process.argv.includes("--built");
export const SITE_URL = `http://localhost:${Number(process.env.LOCAL_PORT) || (BUILT ? 3005 : 3004)}`;
const API_URL = "http://127.0.0.1:55321";
const CRON_SECRET = "placeholder-local-only-at-least-32-characters";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WEB = path.join(ROOT, "apps/web");
/** Says which process of this folder serves SITE_URL. Next.js writes the first one, startSite the second. */
const RUNNING = path.join(WEB, BUILT ? ".next/local-build.json" : ".next/dev/lock");
const AREAS = "la-county-06037-2026-07-12-v2";
/** postgrest is the Data API: nothing uses it, and in production it has to be off (docs/sections/auth-access.md). */
const UNUSED_SERVICES = "vector,imgproxy,studio,postgres-meta,postgrest,mailpit,edge-runtime,logflare,supavisor";

/** Brings the local stack up to date. Quick when it is already running. */
export async function up() {
  let keys = runningKeys();
  if (!keys) {
    requireDocker();
    console.log("Starting the local Supabase. The first start takes about a minute.");
    supabase(`start -x ${UNUSED_SERVICES}`);
    keys = runningKeys();
    if (!keys) throw new Error("The local Supabase did not report the expected local addresses.");
  }
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await applyMigrations(client);
    await loadAreas(client);
    await seedPeople(client, keys);
  } finally {
    await client.end();
  }
  return keys;
}

export function startSite(keys, stdio = "inherit") {
  generateDatabaseClient();
  const next = createRequire(path.join(WEB, "package.json")).resolve("next/dist/bin/next");
  const env = localEnvironment(keys);
  const { port } = new URL(SITE_URL);
  if (BUILT) {
    console.log("Building the site. This takes a minute or two.");
    const build = spawnSync(process.execPath, [next, "build"], { cwd: WEB, encoding: "utf8", env });
    if (build.status !== 0) throw new Error(`The site could not be built.\n${(build.stdout + build.stderr).slice(-4000)}`);
  }
  startClock();
  if (process.env.ID_CHECKS) startStripe(SITE_URL);
  // A day of edits would let the development server grow to many gigabytes. Next.js starts it anew near this limit (in MB).
  if (!BUILT) env.NODE_OPTIONS = "--max-old-space-size=4096";
  // Without fast refresh on the server: after an edit that did not compile it can go on answering with old code.
  const command = BUILT ? [path.join(ROOT, "scripts/local/serve.mjs"), "localhost", port] : [next, "dev", "--no-server-fast-refresh", "--hostname", "localhost", "--port", port];
  const child = spawn(process.execPath, command, { cwd: WEB, env: BUILT ? { ...env, NODE_ENV: "production" } : env, stdio });
  if (BUILT) writeFileSync(RUNNING, JSON.stringify({ pid: child.pid, port }));
  return child;
}

/** Vercel calls this address once a minute (vercel.json) to start whatever is due. */
export function callClock() {
  return fetch(`${SITE_URL}/api/maintenance/run`, { headers: { Authorization: `Bearer ${CRON_SECRET}` }, signal: AbortSignal.timeout(60_000) });
}

/** Here this does it while the site runs. */
function startClock() {
  setInterval(() => { callClock().catch(() => { /* The site is still starting, or has stopped. */ }); }, 60_000).unref();
}

/** True when this checkout serves the local address, false when nothing does. */
export async function siteIsRunning() {
  const answered = await fetch(SITE_URL, { signal: AbortSignal.timeout(30_000) }).then(() => true, () => false);
  if (!answered) return false;
  try {
    const { pid, port } = JSON.parse(readFileSync(RUNNING, "utf8"));
    if (String(port) === new URL(SITE_URL).port && process.kill(pid, 0)) return true;
  } catch { /* No live server in this folder. */ }
  throw new Error(`Another checkout is already serving ${SITE_URL}. Give this one a port of its own, LOCAL_PORT=3006 for example, or its code would be tested instead.`);
}

/** The app's whole configuration, with every value local. */
function localEnvironment(keys) {
  const env = { ...process.env };
  // Blank every configured name first. Next.js never replaces a name that is already set, so
  // apps/web/.env.local, which holds production values, cannot fill a gap below.
  for (const folder of [ROOT, WEB]) {
    for (const file of readdirSync(folder).filter((name) => name.startsWith(".env"))) {
      for (const name of Object.keys(parseEnv(readFileSync(path.join(folder, file), "utf8")))) env[name] = "";
    }
  }
  delete env.NODE_ENV;
  const certificate = findInCheckouts(".certs/norton-web-mail-shield-root.pem");
  if (certificate) env.NODE_EXTRA_CA_CERTS ||= certificate;
  return Object.assign(env, {
    AUTH_RATE_LIMIT_PEPPER: "placeholder-local-only-at-least-32-characters",
    CRON_SECRET,
    DATABASE_POOL_MAX: "5",
    DATABASE_URL,
    DIRECT_URL: DATABASE_URL,
    LIBER_LOI_V1_COHORT_USER_IDS: "*",
    LIBER_LOI_V1_ENABLED: "true",
    LIBER_MESSAGING_V1_COHORT_USER_IDS: "*",
    LIBER_MESSAGING_V1_ENABLED: "true",
    LIBER_SUPPORT_EMAIL: "help@liber.test",
    NEXT_PUBLIC_MAPBOX_TOKEN: publicMapToken(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: keys.PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: API_URL,
    SITE_URL,
    SUPABASE_SERVICE_ROLE_KEY: keys.SERVICE_ROLE_KEY,
    ...(process.env.ID_CHECKS ? STRIPE_ENVIRONMENT : {}),
  });
}

function runningKeys() {
  const output = supabase("status -o env", { optional: true });
  const keys = output ? parseEnv(output) : {};
  return keys.API_URL === API_URL && keys.DB_URL === DATABASE_URL ? keys : null;
}

function supabase(command, { optional = false } = {}) {
  const result = spawnSync(`npx --yes supabase@2.120.0 --workdir scripts/local ${command}`, {
    cwd: ROOT, encoding: "utf8", shell: true,
  });
  if (result.status === 0) return result.stdout;
  if (optional) return null;
  throw new Error(`"supabase ${command}" failed.\n${result.stderr || result.stdout}`);
}

function requireDocker() {
  const docker = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { encoding: "utf8" });
  if (docker.status !== 0) {
    throw new Error("Docker is not running. Start Docker Desktop, wait until it is ready, then try again.");
  }
}

async function applyMigrations(client) {
  const { rows } = await client.query("SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations").catch((error) => {
    if (error.code === "42P01") return { rows: [] };
    throw error;
  });
  const { edited, missing, stuck, unknown } = compareMigrations(migrationFiles(writeBaseline()), rows);
  // A migration that is not released yet may still change, and another branch may have others.
  const other = [...edited, ...stuck, ...unknown];
  if (other.length) throw new Error(`The local database was made with another schema (${other.join(", ")}). Make it anew, everything in it is test data: npm run dev -- reset`);
  if (!missing.length) return;
  console.log("Applying the database schema.");
  prisma(["migrate", "deploy", "--config", "prisma.baseline.config.ts"]);
}

async function loadAreas(client) {
  const { rows } = await client.query("SELECT count(*)::int AS live FROM public.geography_activation_snapshots WHERE rolled_back_at IS NULL");
  if (rows[0].live) return;
  console.log("Loading the Los Angeles areas.");
  const { checksums, files } = readAreas();
  const ledger = [checksums["manifest.json"], checksums["relationships.json"]];
  await client.query("BEGIN");
  await client.query("SELECT geography_admin.stage_service_area_dataset($1,$2,$3,$4,$5,$6,$7,$8)", [
    files["manifest.json"], files["relationships.json"], ...ledger, ...["county", "csa-land", "zcta", "legal-city"].map((name) => files[`${name}.geojson.gz`]),
  ]);
  await client.query("SELECT geography_admin.activate_service_area_dataset($1,$2,$3)", [AREAS, ...ledger]);
  await client.query("SELECT geography_admin.activate_la_county_communities($1,$2,$3)", [`${AREAS}-communities-2026-10-13`, ...ledger]);
  await client.query("SELECT geography_admin.build_la_county_regions()");
  await client.query("COMMIT");
}

/** The county's places as they went into production: each file has to be the one its checksum was written for. */
function readAreas() {
  const folder = path.join(ROOT, "data/geography/los-angeles-county", AREAS);
  const checksums = {};
  const files = {};
  for (const line of readFileSync(path.join(folder, "CHECKSUMS.sha256"), "utf8").trim().split(/\r?\n/)) {
    const [checksum, name] = line.split("  ");
    const bytes = readFileSync(path.join(folder, name));
    // On Windows Git may have written other line ends.
    const content = name.endsWith(".json") ? Buffer.from(bytes.toString("utf8").replaceAll("\r\n", "\n")) : bytes;
    if (createHash("sha256").update(content).digest("hex") !== checksum) throw new Error(`${name} is not the file that was reviewed.`);
    checksums[name] = checksum;
    files[name] = JSON.parse((name.endsWith(".gz") ? gunzipSync(content) : content).toString("utf8"));
  }
  return { checksums, files };
}

/** The generated client is not committed, so a new worktree or a schema change needs a fresh one. */
function generateDatabaseClient() {
  const schema = path.join(ROOT, "packages/db/prisma/schema.prisma");
  const generated = path.join(ROOT, "packages/db/src/generated/client/schema.prisma");
  const text = (file) => readFileSync(file, "utf8").replace(/\s+/g, " ");
  if (existsSync(generated) && text(generated) === text(schema)) return;
  prisma(["generate", "--schema", "packages/db/prisma/schema.prisma"]);
}

function prisma(args) {
  const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], {
    cwd: ROOT, encoding: "utf8", env: { ...process.env, DATABASE_URL, DIRECT_URL: DATABASE_URL },
  });
  if (result.status !== 0) throw new Error(`"prisma ${args.join(" ")}" failed.\n${result.stderr || result.stdout}`);
}

function publicMapToken() {
  const file = findInCheckouts("apps/web/.env.local");
  const token = file ? parseEnv(readFileSync(file, "utf8")).NEXT_PUBLIC_MAPBOX_TOKEN : "";
  return token?.startsWith("pk.") ? token : "";
}

/** Ignored files such as .env.local exist only in the main checkout, so worktrees look there too. */
function findInCheckouts(file) {
  const git = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ROOT, encoding: "utf8" });
  const main = git.status === 0 ? path.dirname(git.stdout.trim()) : ROOT;
  return [ROOT, main].map((folder) => path.join(folder, file)).find((candidate) => existsSync(candidate));
}

function follow(child) {
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code) => process.exit(code ?? 1));
}

async function main([action = "site", ...rest]) {
  if (action === "stop") return void supabase("stop");
  if (action === "code") return void console.log(loginCode());
  if (action === "reset") {
    supabase("stop --no-backup");
    await up();
    return void console.log("The local data is fresh.");
  }
  if (action !== "site" && !(action === "run" && rest.length)) {
    throw new Error("Usage: npm run dev [-- --built | run <command> | code | reset | stop]");
  }
  const keys = await up();
  if (action === "site") return void follow(startSite(keys));
  generateDatabaseClient();
  follow(spawn(rest.join(" "), { cwd: ROOT, env: localEnvironment(keys), shell: true, stdio: "inherit" }));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const words = process.argv.slice(2);
  main(words[0] === "--built" ? words.slice(1) : words).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

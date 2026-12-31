import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findSecrets, scan } from "./secret-scan.mjs";

const rules = (lines, file = ".env") => findSecrets([lines].flat().join("\n"), file).map(({ line, rule }) => `${line} ${rule}`);
const token = (role) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ iss: "supabase", role })).toString("base64url"), "signature"].join(".");
const pooler = "postgresql://postgres.project:strong-db-password@aws-0-us-west-1.pooler.supabase.com:5432/postgres";

test("settings with a secret in them are found, public ones and empty ones are not", () => {
  assert.deepEqual(rules([
    `DATABASE_URL=${pooler}`, "RESEND_API_KEY=re_private-provider-key", "MELISSA_LICENSE_KEY=actual-example-secret-value", "CRON_SECRET=a-long-private-secret",
    "AUTH_RATE_LIMIT_PEPPER=a-private-pepper-value", "VERCEL_TOKEN=a-private-deployment-token", "SUPABASE_SERVICE_ROLE_KEY=a-private-service-key", "MAPBOX_LOOKUP_TOKEN=a-private-lookup-token",
    "STRIPE_SECRET_KEY=a-private-payment-key", "STRIPE_WEBHOOK_SECRET=a-private-webhook-secret", `${"whsec"}_0123456789abcdef012345`,
  ]), ["1 database-address", "2 setting", "3 setting", "4 setting", "5 setting", "6 setting", "7 setting", "8 setting", "9 setting", "10 setting", "11 stripe-secret"]);
  assert.deepEqual(rules([
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_something_public", "NEXT_PUBLIC_MAPBOX_TOKEN=pk.eyJ1Ijoic29tZWJvZHkifQ.public", "CRON_SECRET=", "CRON_SECRET=${CRON_SECRET}",
    "CRON_SECRET=placeholder-at-least-32-characters-long", "AUTH_RATE_LIMIT_PEPPER: ci-only-not-a-secret-at-least-32-characters", "SUPABASE_SERVICE_ROLE_KEY=sb_secret_ci_only_not_real",
    `password: "Use at least 12 characters, longer is better."`,
  ]), []);
});

test("every setting of a line counts, also behind a harmless one", () => {
  assert.deepEqual(rules([
    '{ "CRON_SECRET": "${CRON_SECRET}", "AUTH_RATE_LIMIT_PEPPER": "a-private-pepper-value" }', "CRON_SECRET=$CRON_SECRET AUTH_RATE_LIMIT_PEPPER=a-private-pepper-value npm start", "CRON_SECRET=$CRON_SECRET npm start",
  ], "notes.md"), ["1 setting", "2 setting"]);
});

test("a database's address counts wherever it stands, unless it is this computer's or nobody's", () => {
  for (const line of [`new pg.Client({ connectionString: "${pooler}" })`, `connect("${pooler}")`, `    psql "${pooler}" < file.sql`, `See ${pooler}.`]) assert.deepEqual(rules(line, "notes.md"), ["1 database-address"], line);
  for (const line of ["postgresql://postgres:postgres@127.0.0.1:55322/postgres", "postgresql://a:b@localhost/liber", "postgresql://user:password@db.example/liber", "postgresql://db.supabase.co/postgres"]) assert.deepEqual(rules(line), [], line);
});

test("keys are known by their form, whatever they are called", () => {
  assert.deepEqual(rules([
    `createClient(url, "${token("service_role")}")`, `const key = "sb_secret_${"a".repeat(30)}";`, "-----BEGIN RSA PRIVATE KEY-----", "-----BEGIN PRIVATE KEY-----", "-----BEGIN OPENSSH PRIVATE KEY-----",
    `github_pat_${"a1".repeat(12)}`, `ghp_${"a1".repeat(18)}`, `const mail = "re_${"a1".repeat(14)}"`, `sk_live_${"a1".repeat(12)}`, `sk.${token("x")}`, `AKIA${"A1".repeat(8)}`,
  ], "file.ts"), [
    "1 supabase-secret", "2 supabase-secret", "3 private-key", "4 private-key", "5 private-key", "6 github-token", "7 github-token", "8 resend-key", "9 stripe-secret", "10 mapbox-secret", "11 aws-key",
  ]);
  assert.deepEqual(rules(`createClient(url, "${token("anon")}")`, "file.ts"), []);
});

test("code may name a secret, and only what is written out in it counts", () => {
  assert.deepEqual(rules(["const CRON_SECRET = process.env.CRON_SECRET;", "SUPABASE_SERVICE_ROLE_KEY: keys.SERVICE_ROLE_KEY_OF_THIS_COMPUTER,"], "file.mjs"), []);
  assert.deepEqual(rules(['const CRON_SECRET = "a-real-private-value";', '{ "CRON_SECRET": "a-real-private-value" }'], "file.mjs"), ["1 setting", "2 setting"]);
});

test("the old way in without a password stays out", () => assert.deepEqual(rules('cookies.set("liber_demo", role)', "file.ts"), ["1 login-bypass"]));

test("reads what is in the repository and what is about to be, and nothing that Git ignores", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "liber-secret-scan-"));
  try {
    const write = (file, content) => { mkdirSync(path.dirname(path.join(folder, file)), { recursive: true }); writeFileSync(path.join(folder, file), content); };
    execFileSync("git", ["init", "--quiet"], { cwd: folder });
    write(".gitignore", ".env*\n");
    write(".env.local", "CRON_SECRET=this-computers-own-value");
    write("forced/.env.local", "CRON_SECRET=somebody-forced-it-in");
    write("forced/packed.zip", "PK");
    write("forced/broken.txt", Buffer.from([0xc3, 0x28]));
    write("photo.webp", Buffer.from([0xc3, 0x28]));
    execFileSync("git", ["-c", "core.autocrlf=false", "add", "-f", "forced", "photo.webp"], { cwd: folder });
    write("new.md", "Nothing here.\nCRON_SECRET=not-added-yet");
    assert.deepEqual(scan(folder).map(({ file, line, rule }) => `${file}:${line} ${rule}`), ["forced/.env.local:1 setting", "forced/broken.txt:1 cannot-be-read", "forced/packed.zip:1 cannot-be-read", "new.md:2 setting"]);
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
});

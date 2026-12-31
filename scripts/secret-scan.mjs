// Reads every file that is in the repository, or would be with the next "git add", and names the lines that look like a secret
// or like one of the old ways around the login. What it found is never printed.
//
//   npm run scan
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PICTURES = /\.(avif|gif|ico|jpe?g|mov|mp[34]|png|ttf|webm|webp|woff2?)$/i;
/** Nobody sees what is inside these, so they have no place here. */
const SEALED = /\.(7z|bz2|db|gz|pdf|rar|sqlite|tar|tgz|zip)$/i;
/** The outlines of the places. They have checksums, and LiberDoor refuses any other content. */
const KNOWN = /^data\/geography\/.+\.geojson\.gz$/;
/** These two are full of made-up secrets. */
const OWN = ["scripts/secret-scan.mjs", "scripts/secret-scan.test.mjs"];
const CODE = /\.[cm]?[jt]sx?$/i;

/** What nobody could use: public keys, placeholders, names of settings, and sentences, such as what a form says about a password. */
function isHarmless(value) {
  return /\s/.test(value) || /^(sb_publishable_|pk\.)/.test(value)
    || /^(<redacted>|<secret>|changeme|placeholder|replace-me|your-secret)([-_]|$)/i.test(value)
    || /(^|[-_])only[-_]not[-_](a[-_]secret|real)([-_]|$)/i.test(value)
    || /^\$\{?\w+\}?$/.test(value) || /^(config|env|process\.env)\.[\w.]+$/.test(value);
}

/** A value beside a name that says it is secret, as code, JSON or a settings file writes it. */
function assigned(names, least = 12) {
  const pattern = new RegExp(`(?:^|[^A-Z0-9_])["']?(?:${names})["']?\\s*[:=]\\s*(?:"([^"]+)"|'([^']+)'|\`([^\`]+)\`|([^\\s#;]+))`, "gi");
  return (line, file) => [...line.matchAll(pattern)].some(([, ...found]) => {
    const value = found.find(Boolean);
    // Without quotes code names another variable there.
    return !(found[3] && CODE.test(file)) && value.length >= least && !isHarmless(value);
  });
}

/** The address of a database with its password, wherever it stands. This computer and names that exist nowhere do not count. */
function databaseAddress(line) {
  return [...line.matchAll(/postgres(?:ql)?:\/\/[^\s"'`#<>]+/gi)].some(([address]) => {
    try {
      const { hostname, password } = new URL(address);
      return Boolean(password) && !/^(127\.0\.0\.1|\[::1\]|localhost|example\.com)$|\.(example|invalid|test)$/i.test(hostname) && !isHarmless(decodeURIComponent(password));
    } catch {
      return false;
    }
  });
}

/** Supabase's older secret key is a token that says its own role. */
function serviceRoleToken(line) {
  return [...line.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)].some(([, claims]) => Buffer.from(claims, "base64url").toString("utf8").includes('"service_role"'));
}

const looksLike = (pattern) => (line) => pattern.test(line);
const RULES = [
  ["private-key", looksLike(/-----BEGIN (\w+ )?PRIVATE KEY( BLOCK)?-----/)],
  ["database-address", databaseAddress],
  ["supabase-secret", serviceRoleToken],
  ["supabase-secret", looksLike(/\bsb_secret_[\w-]{24,}/)],
  ["resend-key", looksLike(/\bre_[A-Za-z0-9]{24,}\b/)],
  ["mapbox-secret", looksLike(/\bsk\.eyJ[\w-]+\.[\w-]+/)],
  ["aws-key", looksLike(/\bAKIA[0-9A-Z]{16}\b/)],
  ["github-token", looksLike(/\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,})\b/)],
  ["slack-token", looksLike(/\bxox[baprs]-[A-Za-z0-9-]{20,}\b/)],
  ["stripe-secret", looksLike(/\b([rs]k_(live|test)|whsec)_[A-Za-z0-9]{20,}\b/)],
  ["setting", assigned("(?!NEXT_PUBLIC_)[A-Z0-9_]*(?:API_KEY|LICENSE_KEY|SECRET_KEY|CRON_SECRET|WEBHOOK_SECRET|PEPPER|SERVICE_ROLE_KEY|_TOKEN)")],
  ["password", assigned("api[_-]?key|client[_-]?secret|service[_-]?role[_-]?key|access[_-]?token|refresh[_-]?token|password", 32)],
  // LiberDoor once had a way in without a password. It must not come back under its old names.
  ["login-bypass", looksLike(/demo[-_](auth|session)|demo cookie|liber_demo/i)],
];

export function findSecrets(text, file) {
  return text.split(/\r?\n/).flatMap((line, index) => [...new Set(RULES.filter(([, finds]) => finds(line, file)).map(([rule]) => rule))].map((rule) => ({ file, line: index + 1, rule })));
}

export function scan(folder) {
  // Ignored files, such as a computer's own .env.local, are left alone, unless somebody forced them in.
  const files = [...new Set(execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: folder, encoding: "utf8", maxBuffer: 2 ** 26 }).split("\0"))];
  return files.filter((file) => file && !OWN.includes(file) && !PICTURES.test(file) && !KNOWN.test(file)).sort().flatMap((file) => {
    if (SEALED.test(file)) return [{ file, line: 1, rule: "cannot-be-read" }];
    let bytes;
    try {
      bytes = readFileSync(path.join(folder, file));
    } catch (error) {
      if (error.code === "ENOENT") return []; // deleted, but not committed yet
      throw error;
    }
    try {
      return findSecrets(new TextDecoder("utf-8", { fatal: true }).decode(bytes), file);
    } catch {
      return [{ file, line: 1, rule: "cannot-be-read" }];
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const findings = scan(process.cwd());
  for (const { file, line, rule } of findings) console.error(`- ${file}:${line} [${rule}]`);
  console.log(findings.length ? "\nThese may be secrets, or ways around the login. What stands there is left out here." : "No secrets and no way around the login.");
  process.exitCode = findings.length ? 1 : 0;
}

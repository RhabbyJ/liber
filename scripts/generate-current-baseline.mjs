// The migrations for a database that starts from nothing, like every local copy: one file that stands for the older ones, then the
// newer ones as they are. The first migrations change `spatial_ref_sys`, which belongs to Supabase, so they cannot run there anymore.
// Existing databases go on with packages/db/prisma/migrations. This copy is made whenever a script needs it; Git does not keep it.
//
//   node scripts/generate-current-baseline.mjs     makes it, and stops when one of the older files was changed
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PRISMA = path.resolve(import.meta.dirname, "../packages/db/prisma");
const FOLDER = path.join(PRISMA, "current-baseline/migrations");
/** New databases begin with this one, which stands for all migrations up to the last locked one. */
export const BASELINE = "20260714190000_current_supported_baseline";
const LAST_LOCKED = "20260714150654_add_guided_messaging_v1";
const LOCKED_DIGEST = "0bb97bd74c6a0165df2958e1f46db77580b27306de1764e179d7f1b10695651e";
/** Leaves out what only Supabase itself may do. */
const NOT_OURS = "20260521000005_audit_hardening";
const NOT_OURS_STATEMENTS = [
  "ALTER TABLE IF EXISTS public.spatial_ref_sys ENABLE ROW LEVEL SECURITY;",
  "REVOKE ALL ON TABLE public.spatial_ref_sys FROM anon, authenticated;",
];
/** They add to an enum and use the new value: the addition has to be committed before. */
const ADD_TO_ENUMS = new Set([
  "20260708000012_add_property_subtypes_and_ownership_evidence",
  "20260709000014_add_search_rollup_relation_type",
  "20260711082500_close_property_identity_lifecycle",
]);

const directories = (folder) => readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const count = (source, fragment) => source.split(fragment).length - 1;

/** Makes the copy, as far as it is not there already, and returns its folder. */
export function writeBaseline() {
  const sources = directories(path.join(PRISMA, "migrations")).map((name) => {
    const text = readFileSync(path.join(PRISMA, "migrations", name, "migration.sql"), "utf8").replaceAll("\r\n", "\n");
    return { checksum: sha256(text), name, text };
  });
  const locked = sources.filter(({ name }) => name <= LAST_LOCKED);
  if (sha256(JSON.stringify(locked.map(({ checksum, name }) => [name, checksum]))) !== LOCKED_DIGEST) {
    throw new Error(`A migration up to ${LAST_LOCKED} was changed. They have long been applied everywhere: put it back, and add a new one.`);
  }
  const files = new Map([[BASELINE, together(locked)], ...sources.filter(({ name }) => name > LAST_LOCKED).map(({ name, text }) => [name, text])]);
  mkdirSync(FOLDER, { recursive: true });
  // Another branch may have had others. What is right already is not touched, somebody else may be reading it.
  for (const name of directories(FOLDER)) if (!files.has(name)) rmSync(path.join(FOLDER, name), { recursive: true });
  for (const [name, text] of files) {
    const file = path.join(FOLDER, name, "migration.sql");
    if (textOf(file) === text) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return FOLDER;
}

function textOf(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function together(locked) {
  let policies = 0;
  const sections = locked.map(({ checksum, name, text }) => {
    let body = text;
    for (const statement of NOT_OURS_STATEMENTS) {
      if (count(body, statement) !== (name === NOT_OURS ? 1 : 0)) throw new Error(`Unexpected in ${name}: ${statement}`);
      body = body.replace(`${statement}\n`, "");
    }
    if (ADD_TO_ENUMS.has(name)) {
      const additions = /(?:ALTER TYPE[^\n]+ ADD VALUE[^\n]+;\n)+/;
      if (body.match(new RegExp(additions, "g"))?.length !== 1) throw new Error(`${name} has to add to its enums in exactly one place.`);
      body = body.replace(additions, (block) => `BEGIN;\n${block}COMMIT;\n`);
    }
    // `prisma migrate reset` does not empty the schemas that belong to Supabase, so their policies may be there already.
    body = body.replace(/CREATE POLICY ("[^"]+")\nON (storage\.objects|realtime\.messages)/g, (statement, policy, table) => {
      policies += 1;
      return `DROP POLICY IF EXISTS ${policy} ON ${table};\n${statement}`;
    });
    return { body: body.trimEnd(), checksum, name };
  });
  if (policies !== 18) throw new Error(`The locked migrations have 18 policies on tables of Supabase, not ${policies}.`);
  return `${header(sections)}\n\n${sections.map(({ body, checksum, name }) => `-- BEGIN SOURCE ${name} (${checksum})\n${body}\n-- END SOURCE ${name}`).join("\n\n")}\n`;
}

/** Word for word as it was first applied: its checksum stands in every database that began with it. */
function header(sections) {
  return [
    "-- GENERATED FILE. Run `npm run db:baseline:generate`; do not edit directly.",
    "-- Supported only for a brand-new Liber schema on a current Supabase project.",
    "-- Existing databases must continue to use packages/db/prisma/migrations.",
    `-- Locked source cutoff: ${LAST_LOCKED}. Later migrations remain separate forward files.`,
    "-- Enum additions gain explicit commit boundaries required by the consolidated query; schema semantics are unchanged.",
    "-- Liber Storage/Realtime policy names are dropped before recreation because Prisma reset does not drop platform schemas.",
    "-- The source ledger and SHA-256 checksums follow.",
    ...sections.map(({ checksum, name }) => `-- ${name} ${checksum}`),
    "",
    "-- Fail closed if this fresh-only path is pointed at an existing Liber database.",
    "DO $$",
    "BEGIN",
    "  IF to_regclass('public.\"User\"') IS NOT NULL",
    "    OR to_regclass('public.\"Invite\"') IS NOT NULL",
    "    OR to_regclass('public.markets') IS NOT NULL THEN",
    "    RAISE EXCEPTION 'The current Liber baseline may run only on a brand-new application schema.';",
    "  END IF;",
    "END",
    "$$;",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeBaseline();
  console.log(`${path.relative(process.cwd(), FOLDER)} is there: the older migrations are unchanged.`);
}

// Everything CI checks that needs no server, side by side. About half a minute.
//   npm run check            types, lint, tests, schema, secrets, known holes in packages
//   npm run check -- build   the same, then a production build
// It uses CI's placeholder settings, so it can never reach a real database.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8").replaceAll("\r", "");
const placeholders = Object.fromEntries(
  [...read(".github/workflows/ci.yml").split("\nenv:\n")[1].split("\njobs:\n")[0].matchAll(/^ {2}(\w+): "?(.*?)"?$/gm)]
    .map(([, name, value]) => [name, value]),
);
// `npm test` stays the one list of test commands. The slowest is last there, so start from the end.
const tests = JSON.parse(read("package.json")).scripts.test.split(" && ").reverse();
const queue = [
  "npm run typecheck", "npm run lint", ...tests, "npm run db:validate", "npm run readiness", "npm run scan",
  "npm audit --omit=dev --audit-level=moderate", "npm audit --audit-level=critical",
];
const began = Date.now();
let failed = false;

// Stay out of the way of the person's own apps: low priority, and fewer commands at once when memory is short.
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const atOnce = os.freemem() > 6 * 2 ** 30 ? 4 : 2;
await run("npm run db:generate"); // Types and tests need the generated database client.
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (queue.length) await run(queue.shift());
}));
if (process.argv.includes("build")) await run("npm run build");
console.log(`${failed ? "FAILED" : "All passed"} in ${seconds(began)}.`);
process.exitCode = failed ? 1 : 0;

function run(command) {
  return new Promise((resolve) => {
    const from = Date.now();
    let output = "";
    const child = spawn(command, { cwd: root, env: { ...process.env, VITEST_MAX_WORKERS: "6", ...placeholders }, shell: true });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
    child.on("close", (code) => {
      console.log(`${code === 0 ? "ok    " : "FAILED"} ${command.replace("npm run ", "")} (${seconds(from)})`);
      if (code !== 0) {
        failed = true;
        console.log(output.split("\n").slice(-60).join("\n"));
      }
      resolve();
    });
  });
}

function seconds(from) {
  return `${((Date.now() - from) / 1000).toFixed(0)}s`;
}

// Looks at a running site from outside, as a stranger and as another website would: which pages open, what refuses, and
// what the answers say about themselves. It only asks, so it is safe on the live site after a deploy:
//
//   npm run smoke -- https://liber-one.vercel.app
//
// The addresses come from this checkout, so check out what is live first. npm run journey does the same walk locally.
import assert from "node:assert/strict";
import walk from "./local/journey/strangers.mjs";
import { sendRequest } from "./local/request.mjs";

const wanted = process.argv[2] ?? "";
if (!URL.canParse(wanted)) throw new Error("Which site? npm run smoke -- https://liber-one.vercel.app");
const site = new URL(wanted).origin;
let failed = false;

await walk({
  assert,
  isBuilt: true,
  request: (who, address, options) => sendRequest(site, who, address, options),
  step: async (what, check) => {
    const problem = await check().then(() => null, (error) => error.message);
    failed ||= Boolean(problem);
    console.log(problem ? `FAIL  ${what}\n${problem}` : `ok    ${what}`);
  },
});
process.exitCode = failed ? 1 : 0;

// The production build, answering the way Vercel does. stack.mjs starts it in apps/web for `npm run dev -- --built`.
//
// Next.js's own server (seen in 16.4 to 16.6) says of every page that opens over another one that it was made without a
// query: it sends an empty x-nextjs-rewritten-query. A link that was loaded ahead, /seller/invite/…?home=… for example,
// then does not fit its own answer. The browser asks a second time, or loads the whole site anew. Vercel leaves the
// header out, so nobody sees this there, and without this file nearly every walk on the build would.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const [hostname, port] = process.argv.slice(2);
const next = createRequire(path.resolve("package.json"))("next");
const app = next({ dev: false, hostname, port: Number(port) });
const answer = app.getRequestHandler();
await app.prepare();

createServer((request, response) => {
  const setHeader = response.setHeader.bind(response);
  response.setHeader = (name, value) => (name === "x-nextjs-rewritten-query" && value === "" ? response : setHeader(name, value));
  void answer(request, response);
}).listen(Number(port), hostname, () => console.log(`The production build is ready on http://${hostname}:${port}`));

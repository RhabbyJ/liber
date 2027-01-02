# Section: Testing

How to look at a change is in `.claude/skills/verify/SKILL.md`. This note says what each check proves and how to add one.

| Command | What it proves |
| --- | --- |
| `npm run check` | Everything GitHub checks that needs no server, side by side: types, lint, unit tests, schema, secrets, ways around the login, known holes in packages. `-- build` adds the production build. |
| `npm run test:database` | The rules on the real schema: who may see and do what, what a change causes, two people at the same moment. One area: `-- server/invites`. |
| `SEARCH_SPEED=1 npm run test:database -- speed` | That the search stays fast with 25,000 buyers, and the jobs, the lists and the numbers for admins with 30,000 deals. On its own, with nothing beside it. |
| `npm run journey` | The site itself, used by people in real browser windows: sign up, search, invite, write, plan a tour, agree on a letter, review papers, and what outsiders and forged requests must not get. One walk: `-- invites`. With paid ID checks and plans: `ID_CHECKS=1 npm run journey`, a walk of its own. On the production build: `-- --built`. A failed step leaves a picture in `apps/web/.next/journey/`. |
| `npm run smoke -- <address>` | A site that is already running, seen by a stranger: safe on the live site after a deploy. |
| `npm run readiness` | That a set of settings is complete. `-- --database` compares a database with this code, `-- --launch` asks whether LiberDoor may open to the public. |

`check` uses placeholders and reaches nothing of ours; only `npm audit` asks npm. The database tests and the walks use the
local copy (`npm run dev`) and need Docker.

Outside of testing mode admins need a code from a phone. The test admins have one whose secret is in `scripts/local/login-code.mjs`, and it opens
nothing else: `npm run dev -- code` prints the code of this moment, and `signIn` of `browser.mjs` enters it by itself.

`npm run dev -- --built` serves the production build at http://localhost:3005 with the same data, beside the development server:
for measuring speed, and for what only a build shows. Links load ahead only there. It answers like Vercel and not like
`next start`, which mixes up the query of pages that open over another one (`scripts/local/serve.mjs`).

## Adding a test

- **Pure logic**: a unit test beside the file.
- **A rule about people or a change of state**: `<name>.database.test.ts`. Wrap it in `undone(async (tx) => …)` of
  `server/test/database.ts` and nothing of it stays; the same file makes the people, homes and invites it needs.
- **A flow**: a walk in `scripts/local/journey/<name>.mjs`. It gets people of its own, finds things by the words on them and
  clicks like a person. `scripts/local/journey.mjs` describes its tools. What somebody else did is waited for with `hear`: the
  live service can lose a word of it, and then a page finds out within a minute.
- What changes limits, saves, jobs or states gets a test with two at once.
- The database tests run side by side. A file that locks what everybody needs, or that measures time, goes into `ALONE` in
  `apps/web/vitest.config.ts` and has its turn after the others.
- A new page or route needs nothing for strangers: the walk `strangers` finds it in `app/` and expects a refusal. One that is
  meant for guests is added to the list at its top.
- A bug gets a test that fails without the fix. Never weaken one to let a change pass, and do not test the text of the source.

## Easy to get wrong

- No login bypass, no fixture login, no demo login, anywhere. `npm run scan` looks for the old ones.
- `check` and `journey` both write the database client: one after the other, not at once.
- Look at answers as they are sent, not only at the page: no account ids, exact places, storage paths or other people's facts at
  any depth.
- `npm run scan` reads every file that is in the repository or would be with the next `git add`, also `.env*` files added by
  force. Archives, databases and PDFs are refused, because nobody sees what is inside.
- To prove that somebody can no longer read a file, use one nobody has opened before. A cached one proves nothing.
- A slowed connection holds back every `router.refresh()` on the development server: React waits there for its debug information,
  about 1 MB each time, which comes over the same line. Slow down only the upload, or measure on the build.
- `page.go(address, { early })` holds the scripts of the page back while `early` runs, as on a slow line. `click` and `fill` need
  `{ early: true }` there; otherwise they wait until React has taken over.
- `page.click` waits when it presses the same place again within half a second, because the page takes that for a double click
  (`lib/second-click.ts`). `{ twice: true }` is one on purpose.

## GitHub

- `ci.yml`, for every pull request and for `main`: the checks above, a build, the database tests on a fresh local copy, those
  with many made-up buyers and deals and a time limit, and the walk `strangers` on the production build. The time
  limit is a warning, not a promise about real traffic. The other walks stay local: there is no map token on GitHub.
- `release-readiness.yml`, started by hand for one exact commit: `npm run readiness -- --launch` with production's settings. Its
  environment `production-readiness` needs required reviewers and restricted branches, set in GitHub.

## Packages

Moderate or higher in what ships and critical anywhere fail the checks. Take the smallest version that closes the hole and has
been out for some weeks (`npm install --before=<date>`). Never run `npm audit fix --force`.

The `overrides` in `package.json` are such patches for packages LiberDoor does not choose itself: `deepmerge-ts`, `valibot`, `mysql2`,
`hono` and `@hono/node-server` for Prisma, `postcss` for Next.js, `glob` for Sentry, `vite` for Vitest. Remove one when the package
that needs it asks for a safe version and the audit stays clean without it. npm ignores a new override while `package-lock.json`
holds another version: confirm with `npm ls <package>`.

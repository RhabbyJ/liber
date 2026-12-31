# LiberDoor

A private directory of home buyers in Los Angeles County: sellers search it, invite a buyer to a private property, and the two continue in one conversation. Next.js App Router, TypeScript, Prisma and Supabase (Auth, Postgres, Storage, Realtime), hosted on Vercel.

`docs/PRODUCT.md`, `docs/DESIGN.md` (read it before changing anything people see) and `docs/SECURITY.md` hold what we work by. `docs/README.md` points to the details: read the note for the area you change, not the whole folder.

## Never, without the owner's word in that conversation

- Push to `main`. It deploys https://liber-one.vercel.app at once.
- Change production data or settings. There is one database, Supabase `qfjcrhkjlczvzakxives`. Vercel previews and `apps/web/.env.local` use it too, so never start the site, sign up or run a test with that file. Reading production is fine.
- Widen the product beyond `docs/product/V1_DEFINITION.md`.

Never print or commit secrets or private data. The repository on GitHub is public: how the live site is set at the moment, and what is still open there, does not belong in it. Never edit a migration that is on `main`: add a new one.

## Layout

- `apps/web/app` has the pages and routes, `apps/web/server` the access rules, domain logic and integrations, `apps/web/components` and `apps/web/lib` the interface and browser-safe helpers.
- `packages/db` has the Prisma schema and migrations, `packages/validators` the shared input rules, `scripts` the checks and operations.
- This Next.js is newer than your training data. Its documentation is in `node_modules/next/dist/docs`.

## Working

- Finish what was asked, end to end. Fixes, tests and notes along the way need no approval. Fix causes, keep patterns that work, and delete what your change makes obsolete.
- Work on a branch in a worktree from `origin/main`. Leave other people's changes and worktrees alone, and remove yours in the session that merges or drops it.
- When behavior changes, update the note that describes it in the same change. Plans, audits and evidence belong in the conversation or the pull request, not in `docs/`.

## Checking your work

Nothing is done until you have seen it work: follow `.claude/skills/verify/SKILL.md`.

- `npm run dev` starts the site at http://localhost:3004 with its own local database and test people. Nothing there reaches production.
- `npm run check` runs types, lint, tests, schema, secret and package checks. Add `-- build` for a production build.
- `npm run journey` walks the local site as guest, buyer, seller, outsider and admin.

Say what you checked and what you did not.

## Production

Vercel project `liber` (`prj_IgJcwwljq4W8LZbmC0TmEA7DDw8w`, team `team_bXciCTrQsaYvLLQFXGNKtVKc`) and GitHub `RhabbyJ/liber`. A deploy never applies migrations. A release with one follows "Production" in `docs/sections/database.md`, never just a push.

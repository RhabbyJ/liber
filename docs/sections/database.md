# Section: Database

Postgres 17 with PostGIS on Supabase, used through Prisma. The server decides who may do what; the database holds the
rules that must be true whichever code asks.

## Where things are

- `packages/db/prisma/schema.prisma`: the tables. A comment says what a column means when its name does not.
- `packages/db/prisma/migrations`: the history of databases that already exist, production above all (`prisma.config.ts`).
- `packages/db/prisma/current-baseline/migrations`: the same for databases that start from nothing, like every local copy
  (`prisma.baseline.config.ts`). `scripts/generate-current-baseline.mjs` makes it whenever a script needs it; it is not in Git.
- `packages/db/src`: the client and its small connection pool.
- `apps/web/server/test/database.ts`: ready-made people, homes and deals for tests; everything is undone after each one.

## What the database answers

Ask these views in the schema `app_private`. Never write their conditions into a query of your own.

| View | Answer |
| --- | --- |
| `active_sellers` | who may search, save and invite |
| `active_buyers` | buyers with a working account whose profile is not hidden, also drafts and paused ones |
| `listed_buyers` | those a seller can find at this moment |
| `ready_homes` | homes that may be sent, and for which version of their address |
| `deals` | for every invite: `WAITING`, `OPEN` or `ENDED`, why it ended, and what holds it up |

`invite_refusal(seller, profile, home)` says why an invite cannot be sent, or null. `end_invites` ends invites with
everything that hangs on them. In the code, `server/deals/deals.ts` is the one place that reads and ends deals.

## What it makes sure of

- **Browsers reach nothing.** `anon` and `authenticated` have no way into the schemas `public`, `app_private` and
  `geography_admin`, nor rights on any table, view or function of ours. Row security is on everywhere, both storage buckets
  are private and have no policies. Uploads and downloads use signed addresses the server makes. The one policy lets people
  receive their own hints (`user:<id>`), which carry ids and never content. The schema `public` itself is shut because PostGIS
  keeps a table and hundreds of functions there that belong to Supabase and are open to everybody: we cannot shut those.
- **An account** belongs to one Supabase account with the same id and address, for good. A new one starts without a name
  or a role, whatever the browser sent along.
- **A published buyer** has a maximum budget, a home type and an open area. Closing an area turns the buyers who only
  wanted that one into drafts.
- **A home** is its address. When that really changes, the home counts as another one: ownership, photos and open deals
  end with the old address. Other spelling changes nothing.
- **An invite** needs an approved seller, a ready home and a buyer who can be found; only one at a time for the same three.
  It opens the conversation in the same step.
- **A conversation** numbers its lines without gaps, only its two people write, and nothing sent can be changed or removed. The one
  exception is `forget_deals`, for chats whose two people have both been deleted (`personal-data.md`).
- **A deleted account** keeps its empty row, suspended for good (`erasedAt`).
- **A letter of intent** needs an open deal. One is open at a time, the two sides take turns, and versions and events
  cannot be changed. What became of agreed terms stands in dates of their own (`contractAt`, `saleClosedAt`, `fellThroughAt`).
- **A report** is about one message or about one buyer's page, and keeps what was said there at that moment.
- **A payment** is one ID check: the number of Stripe's page is unique (`IdentityCheck`). **A plan** has Stripe's number as its id (`SellerSubscription`).
- **A home without a reviewer** is one that was verified by records: its decision has no `decidedByUserId` and names what was compared.
- **Decisions** about documents, homes, reports and accounts are added to `AdminAuditLog` or their own history, never overwritten.

`apps/web/server/test/rules.database.test.ts` and the `*.database.test.ts` files beside the code prove these.

## Changing it

1. Change `schema.prisma` and write `migrations/<time>_<name>/migration.sql` by hand: `BEGIN; … COMMIT;`, and a first
   paragraph that says why. Move existing rows; stop with an error on anything the file does not expect.
2. `npm run dev -- reset` builds the local copy again from nothing. `npm run test:database` makes the client anew and tries the
   rules on it.
3. `npm run check` tries the code against the new client.
4. When it touches rows that exist, try it on a copy of the old schema with rows like the ones in production first.
   A script did that for the migration of 2026-12-24 and can be copied: `git show 217e62dd:scripts/local/upgrade.mjs`, only on the
   owner's computer (local branch `archive/rebuild-history`).

A migration that is not on `main` yet may still be edited. `npm run dev` then asks for a `reset` of the local copy.

Worth knowing:

- Never edit a migration that is on `main`, nor the locked baseline. Add a new one.
- Prisma sends a file as one query, so a value that is added to an enum cannot be used in the same file; `psql` hides that. Make
  the type anew instead, like `DocumentStatus` in the migration of 2026-12-24.
- Columns called `timestamp(3)` hold UTC without saying so: compare them with `timezone('utc', now())`, not with `now()`.
- Lock in this order: account or profile, home, invite, conversation, letter; a paper or a badge after its profile or its home.
  Two people pressing at once is the normal case.
- `FOR UPDATE` is for a row that goes away. Otherwise `FOR NO KEY UPDATE`: a new row that points to it waits for the first and not
  for the second.
- A change gets ten seconds, and five of them for one wait until somebody else is done with a row. Then the database itself
  gives up, and the person reads that LiberDoor can't be reached right now. Outside of a transaction the driver stops waiting
  after 15 seconds. The pool has two connections, so do not hold one while calling another service.
- `spatial_ref_sys` belongs to Supabase. The first migrations tried to change it, which is why new databases need a
  baseline of their own.

## Production

The database is in Ohio (`us-east-2`), and `regions` in `vercel.json` keeps the server code beside it, in Cleveland (`cle1`): a page
asks the database several times, so a longer way between the two costs more than one to the visitor. Whoever moves one moves both.

One database, Supabase `qfjcrhkjlczvzakxives`, for the live site and every preview. A deploy never applies migrations. The
head of a migration says whether the old code can run on the new schema. If it can, apply it and deploy whenever you like.

If it cannot, the site is broken from the migration until the new code is there. So that is built before, from a clean
checkout of the commit that goes live:

1. Count in production what the pull request says has to be counted. Have a backup that can be restored. In the clean checkout run
   `npm ci`, and copy the folder `.vercel` from the main checkout into it: it names the project, or Vercel would offer a new one.
   Then `node --env-file=<main checkout>/apps/web/.env.local scripts/readiness.mjs`: it names a setting that is missing and never
   prints one. Without `DIRECT_URL` step 3 would go through the pool, which is not made for migrations.
2. `npx vercel deploy --prod --skip-domain` builds the new code without giving it the site's address, and prints its own.
3. `node --env-file=<main checkout>/apps/web/.env.local node_modules/prisma/build/index.js migrate deploy`. Prisma prints nothing while
   a file runs. Leave it alone. By itself it reads no `.env`: without this option it has no address to go to.
4. `npx vercel promote <that address>`. Nothing is built again, so this takes seconds. Pushing to `main` afterwards deploys the
   same code once more.
5. After a minute `node --env-file=<main checkout>/apps/web/.env.local scripts/readiness.mjs --database`: every migration applied
   and unchanged, nothing open to browsers, the clock running. Then `npm run smoke -- https://liber-one.vercel.app`, and look at the site.

If the migration fails, Postgres takes the whole file back. If the connection broke instead, the database goes on with the file
and may finish it, and Prisma never hears of it. So look before you touch the ledger row: wait until `pg_stat_activity` shows the
file no longer running, then ask for something only the new schema has. Nothing of it there: `migrate resolve --rolled-back <name>`
(the way of step 3), correct the cause and deploy again. All of it there: `migrate resolve --applied <name>` and go on with step 4.
Those are the only two uses of `migrate resolve`. Never restore the application's tables alone: the database, the accounts in
Supabase and the version of the code belong together.

Production has `20260707000009_add_avatar_variant` with other comments than our file, and four files of 9 July 2026 with Windows line
endings. The SQL is the same, so `scripts/readiness.mjs` accepts those five checksums.

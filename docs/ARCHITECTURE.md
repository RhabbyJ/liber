# Architecture

One Next.js application on Vercel and one Postgres on Supabase. Nothing measured so far asks for more, so there is no
queue, no cache and no second service. Before adding one, or raising `DATABASE_POOL_MAX`, measure: request and query times,
database connections, payload sizes, the age of the oldest waiting mail.

## The way of a request

1. `proxy.ts` runs before every page: a fresh security policy with a nonce, a session renewed when it is about to end, and
   people who are clearly signed out sent to the login page. Everything under `/api` passes through and checks for itself.
2. `server/session.ts` says who is asking. The token is checked without a network call; one query then says whether the
   session still exists and what the person may do. When Supabase or the database is away it throws `UNAVAILABLE`, because
   an outage must not look like being signed out.
3. A page reads what it shows on the server and hands components only what they show.
4. A change is a server action made with `action()` and sent by `<ActionForm>`, or a JSON route made with `route()`. Both do
   the same in the same order: signed in, role, limit, input, then the work.

| Need | Use |
| --- | --- |
| Who is asking, on a page | `requireUser(next)`, `requireSessionRole(role, next)`, `getSessionUser()` |
| A form | `action({ input, limit, name, role }, run)` in `server/core/action.ts`, `<ActionForm>` in `components/ui/form.tsx` |
| A JSON route | `route({ body, limit, name, params, query, role }, run)` in `server/core/route.ts` |
| Input rules | one schema per form or route in `packages/validators`, used by both sides |
| Refusing | `throw notFound()`, `conflict("…")`, `invalid("…", { field: "…" })` from `server/core/errors.ts` |
| Several writes | `inTransaction(run)` in `server/core/db.ts`: tried again when two collide, so nothing in it may reach outside |
| A limit | `limit({ max, name, per }, who)`: counted in the database, for all servers together |
| What comes after a form | return `{ message, next }`: said as a toast, then on to that page. `flash()` and `redirect()` are for logging in and out |

A refusal is a value the person can read. Anything else that is thrown is a fault: `reportError()` writes one line without
private data, and the person sees a general sentence. "Does not exist" and "not yours" get the same answer.

## Folders

- `app`: pages and routes, thin. `@overlay` shows a buyer, an invite form or the login over the page one came from.
- `server/<area>`: what the area may do and how. `server/core` holds the wrappers above, `server/deals` everything about
  two people dealing with each other, `server/notify` what LiberDoor tells people, `server/jobs` what runs without a click.
- `components/<area>`, with `components/ui` for the shared parts and `components/shell` for the frame around every page.
- `lib`: helpers that also run in the browser. Nothing in it may read a secret or the database.
- `packages/validators`: input rules. `packages/db`: schema, migrations and the client. Its rules: `sections/database.md`.

## People

- Accounts are Supabase's; `User` has the same id. Roles, approvals and suspensions live in our tables and nowhere else:
  never decide anything by what the browser or the token's own data says.
- Other people see a first name, the first letter of the last name and a code of 12 characters (`server/people.ts`). Never
  the account id, the e-mail address or the full name.
- A guest sees four buyers and may filter them. A signed-in person without seller approval sees all of them with budgets
  in steps. An approved seller sees exact budgets, the full page of a buyer, and may invite.
- Blocking and suspending are never told to the other side, and every place that lists people asks for both.

## Deals

An invite opens a conversation; in it are the messages, the tours and the letter of intent. `app_private.deals` says of each
invite whether it waits, is open or has ended, and what holds it up. `server/deals/deals.ts` reads it, locks it and ends it.
Losing an approval, hiding a profile or suspending a seller puts deals on hold; only an ending ends them, and it closes the
letter and the tours in the same step. Whoever changes several of these locks them in one order: the account or the profile,
the home, the invite, the conversation, the letter. A paper or a badge comes after its profile or its home.

## Files

Two private buckets. `property-images` for photos, `verification-documents` for papers.

- The server starts an upload and picks the path, the browser sends the file straight to storage with a signed address, and
  the server then looks at what arrived: size, first bytes, and that it opens. Only then does a row exist.
- Photos are written again at three widths, turned upright and without what the camera noted. `/api/property-images/<id>`
  hands them to the owner, to a buyer with a deal about the home and to admins.
- Papers are kept as pictures the server draws of them, never as the file that was sent. After that they are not changed or replaced.
  `/api/documents/<id>` streams them to their owner and to admins, and writes down when an admin opens one.
- No page, log line or answer holds a storage path. Uploads nobody finished are cleared away by a job.

## Telling people

`notify(tx, "INVITE_RECEIVED", userId, …)` writes the line for the bell, and the mail where there is one, in the
transaction that made it true. `server/notify/catalogue.ts` holds every text. Mail waits in `EmailOutbox` with ids and numbers only;
whether it is still wanted and still true is asked when it is sent. Mail never says who, where, how much or what was written.

Pages stay current through one private channel per person: the database sends a hint with ids, and the page asks the server
again. Without the channel it asks now and then. The live service loses hints while it reconnects to the database, so the frame
reads the counts once a minute and tells the open page when something is new that nobody announced.

## Jobs

`/api/maintenance/run` is called every minute, by Vercel in production and by `npm run dev` locally, and starts the jobs that
are due (`server/jobs/list.ts`). Each works in small steps, may run twice at once without harm and stops in time.
`JobRun` keeps what they did, and `/admin/health` says what is late or failing.

## Outside services

Supabase (accounts, database, storage, live hints), Mapbox (drawing the map, looking up addresses), Melissa (facts about a home and
its recorded owner, off without a key), Stripe (ID checks, passes and their payment, off without its two keys), Resend (mail, off without a sender), Sentry (errors only, off without a key). Each has a time limit, is
only called from the server when it costs money, and its absence must not break a page. What people type goes to them only
when the feature needs it: an address to look it up, never anything about a person. Only an ID check goes further, and there people type everything
into Stripe's own pages: we get the result and the name on the ID, compare its address with a home without keeping it, and never see a card or a picture.

## Logs

One safe line per fault: a fixed label, the kind of error, a shortened message. `server/error-summary.ts` takes out addresses,
tokens, file names and quoted values. Never log bodies, cookies, names, messages or terms. Sentry gets the same, without
request data, tracing or anything from the browser.

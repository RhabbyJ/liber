# Section: Email and jobs

The emails that bring people back, and everything that happens without a click: expiring, reminding, cleaning up.

## Email

`queueMail()` writes a row in `EmailOutbox`: the kind, for whom, about what, the link, and the words, which name nobody. No email
address. The job "Send emails" (`server/notify/outbox.ts`) takes the rows whose time has come: what is urgent first (`rank` in the
catalogue, a cancelled tour before all, a morning alert after all), then what has waited longest.

1. It marks the next row as its own, with everything else this person would be told within five minutes and can switch off together:
   that is one email. For each it asks why nobody needs it any more: seen on LiberDoor, replaced by something newer, switched off,
   account suspended, no longer true. Then the row is cancelled and says which.
2. It writes the email (`template.ts`) and hands it to Resend (`sender.ts`) with a key that makes a second attempt the same email.
   Should the server stop in between, the lease ends and the next run takes the same rows again. Nothing waits with a lock.
3. The answer decides. A refused address is not tried again by itself. An outage is tried again with growing gaps for two days. A bad key or
   an empty quota stops the queue without using up an attempt.

Emails say what happened and until when there is an answer to give, never who, where, how much or what was written. They have one
button, and their text only says what the subject does not. "Unsubscribe" is a sealed link for one person and one topic: it works for
90 days, without a login, also in one press from the mail program (`app/unsubscribe`, `app/api/unsubscribe`).

Look at them in development: `/api/notifications/preview?mail=INVITE_RECEIVED`, `&as=text` for the plain text, and `mail=` more than
once for one email about several things.

| Setting | Without it |
| --- | --- |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `SITE_URL` | Nothing is sent, and `/admin/health` says so. What waits longer than two days is cancelled, so the first day with a sender brings only what is still new. |
| `LIBER_SUPPORT_EMAIL` | No reply address, and no email asks for a reply. `/admin/health` says so |

On a developer's computer emails only count as sent. Addresses that cannot exist (`@liber.test`, `@example.com`) never get one.

## Jobs

`/api/maintenance/run` is called once a minute, by Vercel (`vercel.json`, needs the Pro plan) and locally by `npm run dev`, with
`Authorization: Bearer <CRON_SECRET>`. `server/jobs/runner.ts` starts what is due, two jobs at a time, and stops after 45 seconds of
the 60 a request may take. What is left waits for the next minute.

- Each job runs in one place at a time, however many clocks call. One that fails or hangs stops no other.
- A failed job is tried again after ten minutes at the latest. The same problem is reported once a day and not once a minute.
- `JobRun` keeps every run: when, whether it worked, what it did in counts, the error in words. One that could not even begin has a
  record too. Runs that did nothing go after a day.

A new job is an entry in the `jobs.ts` of its area, collected by `server/jobs/list.ts`: a name an admin understands, `every` in
minutes, and `run({ deadline, now })`. It takes the oldest first, stops at the deadline, and returns counts under words an admin
reads: `{ expired: 3 }`. `eachDue()` in `server/jobs/job.ts` does that with one row for each transaction, so one that fails holds up
nobody; `repeat()` goes on batch after batch. Test it with two at once.

`/admin/health` says in a sentence each whether emails, payments, jobs and storage work (`checkup()` in `server/admin/health.ts`), sends
given-up emails again, and shows each job and the queue under "Details". What is wrong also stands on the first page of the admin
area. "Clear old records" removes notifications after 180 days, emails after 60, runs after
30, and rate limits that no longer count.

## Easy to get wrong

- `data.due` is when an email was first meant to go out. `nextAttemptAt` moves with every attempt.
- `EmailOutbox` and `Notification` hold times without a zone (UTC), `JobRun` with one. Compare with `timezone('utc', now())` there.
- Times are stored in milliseconds, and Postgres also rounds up: a stored `now()` can lie after `now()` in the same transaction.
- Links to unsubscribe are sealed with `AUTH_RATE_LIMIT_PEPPER`. A new pepper breaks those in emails already sent.
- `ADMIN_DAILY` comes between 8 and 12 in Los Angeles, only when something waits that this admin may decide, and never in testing mode.
- Resend takes two emails a second, so one run sends about 45 at most. The others wait for the next minute.
- `outbox.database.test.ts` holds the whole queue while it runs. A walk in the same moment sees no email go out.

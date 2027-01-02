# Section: Notifications

What LiberDoor tells people: one line in the bell and on `/notifications`, and one email for what cannot wait. How the emails get out
is in `email-maintenance.md`. Unread messages are not in here: they have their own count.

## Where things are

- `server/notify/catalogue.ts`: every kind with its title, line, link and email. No such text stands anywhere else.
- `server/notify/notify.ts`: `notify(tx, kind, userId, data)`, and `queueMail(tx, …)` for an email without a line in the bell.
- `server/notifications.ts`: what the frame shows on every page (`readActivity`), the list, and marking as read. `app/api/notifications`
  has the routes: the counts, `/feed` for the list, and `/preview` for looking at emails, which only exists in development.
- `app/notifications`, `components/notifications`: the page and the switches for emails, shown on `/account#notifications`. The rows
  are `components/shell/notification-rows.tsx`, the same as in the bell. Back brings the list as somebody left it, also the older
  part: it stays in the memory of the tab, and the step of the history says whose it is.
- `components/shell/live-activity.tsx`, `lib/live.ts`: every open window hears of a change at once and reads the counts again; without
  the live connection it asks every ten seconds. The chat in front of somebody does not count, and nothing pops up about what the
  page shows already: its own address, a link in an open chat (`data-chat`), or what it names in `<Shows>`.
- `server/notify/preferences.ts`, `lib/notification-topics.ts`: which emails somebody wants, and which switches fit which role.

## Rules

- People hear of what others did or what time did, never of what they did themselves.
- The same thing is told once: a kind and its `subject` make the key, however often the code says it.
- The bell says how things stand, not how they went. A new line takes the place of older ones about the same chat, home, badge, saved
  buyer or saved search (`REPLACES` in the catalogue, `Notification.about`) that nobody has read, and their emails are not sent.
- Read is read everywhere. Opening a row marks it, and so does reaching its page in any other way; looking at the list does not.
  What was read in the app is no longer sent by email.
- In the app everything is always shown. The switches are for emails, and emails about the account itself have none.
- In the app a line names the person, the home and the time, already in its title. An email says that something happened, and until
  when there is an answer to give or when a tour is: no names, addresses, amounts or words of others. What a plan costs is the one exception.
- Both name the end ("Reply by Sat, Dec 26, 11:00 AM PT") and never how long there is: nobody knows when they are read. Whoever calls
  `notify()` gives it in words, `endTime()` of `lib/format.ts`.
- A line holds for everybody who can get it: a home can be verified before its seller is approved, a badge be there before the profile
  is published.
- People read and mark their own only. A foreign id and an unknown one get the same answer.
- What the other person reads of a hold is the same for every cause and never says whose it is. A notice that comes at the moment of a
  block, a suspension or a review, or in words of its own, would give it away.
- A buyer in the search whom nobody has invited for two weeks hears once how many sellers have looked, and what is most likely to help.
- A line stays for 180 days.

## A new kind

1. An entry in the catalogue. Its link is the page about the thing itself, and that page must still say something useful when the
   thing has ended or somebody else's part of it is gone.
2. `notify()` in the transaction that makes it true, for the other person.
3. When its email can stop being true while it waits: a check in `STILL_TRUE` (`server/notify/wanted.ts`), tested both ways.
4. When it makes older lines pointless: a row in `REPLACES`.
5. When its first word is new: an icon in `lib/notification-icon.ts`.
6. The walk `notifications` follows the links of all kinds as their reader. Tell it at its top who gets the new one.

## Easy to get wrong

- `readActivity` is read with every page. It is one round trip to the database: a new count goes into the same query.
- Days and times come from `lib/format.ts`, which holds them together with no-break spaces: no line ends between "11:00" and "AM".
  They stand like that in the table too. The subject and the plain text of an email have ordinary ones.
- The link is stored with the row. When a page moves, keep a redirect for as long as rows live.
- The catalogue has no imports at run time, because the walk reads it in plain Node.
- A notice that a job sends has settled already. Its email waits no longer (`wait: 0`).
- The count in the frame is the truth. The list shows no unread dot when the count is 0, and is read again when it changes, until
  that has worked.
- In "Unread" a row stays after it was opened, so that nothing moves under the finger.

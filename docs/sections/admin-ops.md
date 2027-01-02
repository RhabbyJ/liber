# Section: The admin desk

What waits for the team, the oldest first, with everything needed to decide it on one page. `/admin` is the desk, `/admin/people`
finds everybody, `/admin/history` says what admins did, `/admin/health` whether everything works (`email-maintenance.md`). Homes, documents
and badges have rules of their own in `verification-documents-badges.md`.

## Where things are

- `server/admin/waiting.ts`: the only definition of what waits, in which order, and what stands before and after a case. The
  number beside "Admin" counts the same list.
- `server/admin/actions.ts`: what a browser can ask for. What it does is in `accounts.ts` (people, names, sellers' access, hidden
  profiles, admins), `reports.ts`, `open-deals.ts` and `server/verification`.
- `server/admin/decided.ts`: what the second of two admins reads, and whose decision it is not. `sign-in.ts` and `jobs.ts` tell
  Supabase who may log in.
- `server/admin/numbers.ts`: "How it goes", from the first account to the sale, and what plans bring in a month. It is counted from the
  tables at that moment and nothing is tracked for it. Suspended accounts, test homes and what test cards paid are left out.
- `server/admin/health.ts`: one sentence each for emails, payments, jobs and storage, for whoever runs LiberDoor and not only for
  whoever wrote it. What only a developer reads is folded under "Details". The desk shows what is wrong.
- `server/admin/id-check.ts`: where somebody's ID check stands, in words. Never the number or the birth date: nobody asks Stripe for them.
- `server/admin/history.ts`: each entry of the audit log as a sentence. `search.ts`: whom a few typed words mean, there and in the
  list of people, by name, email, code or the address of a home. `known.ts`: what speaks against somebody, beside their name on every case,
  and what LiberDoor has checked about them, beside a report.
- `packages/validators/src`: `admin-rules.ts` has the reasons to choose from, `admin.ts` what each form may send. The rules bring
  no zod to the browser.
- `components/admin`: `deciding.tsx` knows which question of a case is open and which documents could be seen, `question.tsx`
  opens one in the bar at the bottom, `keys.tsx` presses buttons with letters, `way.ts` leads back.
- `components/seller-access-note.tsx`: what a seller without access reads on their own pages, with "Ask again".

## How a decision works

- Outside of testing mode nobody is an admin before they have entered the code from their phone (`auth-access.md`).
- Every page asks `requireSessionRole("ADMIN")` itself and every action has `role: "ADMIN"`. Everybody else gets the answer of an
  unknown address.
- One transaction locks the row, changes it, writes `audit()` and tells the people it concerns with `notify()`. An entry has to
  make sense a year later, so what can change goes into its details: the address of a home, the last day of a badge, the reason.
- Each form carries `seen`, the state its page showed, for a profile also when its buyer last saved it. When that is no longer
  the state, nothing changes and the admin reads what happened: nobody overrules a decision or a reason they have not seen, or
  decides about words they have not read. Every decision can be changed later.
- The same decision can arrive twice, because a browser repeats a request whose answer got lost. The admin then gets the first
  answer once more, and nothing happens a second time.
- `?show=<list>` says from which list of the desk a case was opened. After the decision the next one of that list opens; without
  it the page stays.
- The next case has its buttons where the last one had them. So nothing is decided in its first second, and nothing is approved
  before its documents were on the screen. The message names the person it was about.
- A question opens in the bar and leaves the documents in view. What was typed in it stays until the case is decided. When
  another admin was faster, it closes.
- Saying no takes a reason from a short list or in own words, and the person reads exactly that. Two reasons stay with the team:
  whoever reported hears that somebody looked at it, and the two in a chat that an admin ended hear that it has ended.

## Rules

- Reports about money, fraud, threats and discrimination stand first, then whoever has waited longest. What suspended people sent
  waits until they are back.
- Such an urgent report also goes to every admin at once, in the bell and by email (`tellOfReport`). Everything else that waits is in one
  email in the morning. Whom it is about hears nothing while there is another admin, and neither does anybody who is an admin only
  because of testing mode.
- Whoever reported hears that somebody looked at it. After a report about money that comes with a warning, whatever was decided.
- Nobody decides about themselves while there is another admin: their home, documents, profile, access, or a report they made or
  are the subject of. It is not on their desk (`isForOthers`), and nothing tells them that somebody has reported them. Whom a
  report is about is not that other admin: between the only two, the one who made it decides it.
- A report is about a message or about a buyer's page and keeps what was said there then. Of a chat admins see nothing but that.
  Beside a page stands what its buyer has changed since.
- A reported page can be hidden from there, in one transaction with the decision about the report. Dismissing the report after all
  shows the profile again only if that decision had hidden it. Other reports about the same page go on waiting, because
  everybody who reported something hears that it was looked at.
- Suspending an account logs it out everywhere and ends its invites and chats for good; restoring brings back the account, not
  those. Taking away a seller's access and hiding a profile only put them on hold. A seller who was approved by mistake waits for a
  decision again. Until then that is a hold too, and the seller, the desk and the person's page all call it one.
- Two questions about one person have a bar each. The list a case was opened from decides which comes first.
- A name that stands on documents is changed here only. The person hears of it.
- Nobody suspends themselves or takes away their own admin role, and admins are changed one after the other, so one always stays.
  Somebody becomes an admin only after a first login: before that nobody knows whether the email is theirs.
- A home in the archive has nothing to decide, but a wrong approval can still be taken back there. Otherwise it would come back
  verified.
- Testing mode makes everybody an admin. Once it is off, a red line on the desk and on the health page says how many are one only
  because of it, and one press takes the role from all of them except for whoever presses and whom an admin has chosen: "Keep as
  admin" on a person's page. Only the audit log knows where a role came from (`test-admins.ts`), nothing else is read from it.
- A new seller does not wait here: their first verified home gives them access. Only sellers somebody has decided about before, or whose
  verified home was there first, are cases (`asksForAccess`), and only they have the bar with "Approve". For anybody else a person's page
  has "Give access without a verified home", which first says what nobody has checked.
- "Invites and chats" on a person's page names the furthest step of each: a tour, whose turn a letter is, terms aligned, under contract, sold.
  Never what a letter says.
- A rejected seller can ask again, three times in seven days. A suspended one cannot.
- Somebody who closed their own account reads as "closed this account" on their page, and "Restore" brings it back for 30 days. Then, or after
  "Delete for good", nothing personal is left of it and the page says so (`personal-data.md`).
- "Verify ID yourself" and "Reset login code" are on the person's page too. Nobody does either for themselves.
- A person's page says which plan a seller has and where the ID check stands, with the payment in Stripe behind it. Money itself is
  handled there: a full refund ends the ID check and the badge it gave, and one of a bill of this month ends the plan. A home that was
  verified with that check, and a published profile, stay until an admin takes them back.
- A hidden profile waits here again as soon as its buyer has changed it. The case shows what is new beside what stood there when it
  was hidden (`hiddenAs`).
- LiberDoor goes by `User.status`, so a suspended person is out at once. Supabase is told right away and again for about three hours.
  After that it stands on the desk and on the health page until somebody presses "Try again". The newest decision always wins.

## Easy to get wrong

- A new kind of case is a part of `waiting`, a name in `CASE_LISTS`, a page, and a place in `caseHref`.
- A new `audit()` action needs its sentence in `RULES` of `history.ts`. Without one it shows under "Everything else" by its name.
- What is wrong with a message and with a page has the same codes in the database and other words: `reportLabel` knows which.
- `refresh()` comes first in an action, so that the page also shows what is there after a refusal.
- `KeepFresh` reads a page again when the number of open decisions changes, never while a question is open.
- A button gets its key from `aria-keyshortcuts` alone. "?" lists what the page has.
- `app/loading.tsx` lets every page stream: a stranger's redirect arrives inside of an answer with the status 200, without any
  data. A `loading.tsx` also covers the pages below it, which is why the desk and the list of people are in route groups.

`npm run journey -- admin` goes through all of it, `server/admin/*.database.test.ts` hold the rules and the races.

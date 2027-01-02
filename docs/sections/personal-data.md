# Section: Personal data

What LiberDoor knows about people, how long it stays, how it goes, and what to do when somebody has seen it who shouldn't.
Who may see what is in `SECURITY.md`. `/privacy` tells people the same in their words, so the two change together.

## What is kept, where and until when

| What | Where | Until |
| --- | --- | --- |
| Account: name, email, roles, last visit | `User`, Supabase Auth | 30 days after they closed it |
| Internet address and browser of a login | Supabase Auth (sessions, its log) | The login ends; the rest with the account |
| Password | Supabase Auth, as a hash | With the account |
| Login code of an admin | Supabase Auth, its secret | They are no admin any more, or another admin resets it |
| Buyer's profile, seller's homes and photos | our tables, Storage | With the account |
| Papers | Storage, as pictures we made of them | 30 days after they stop counting, or after the last thing that happened while nobody is asked to look at them. That there was one, and what was decided, stays with the account |
| ID check: result and the name on it | `IdentityCheck` | With the account |
| ID check: pictures, number, birth date, face | only at Stripe | The check has run out or was refunded, 90 days if nobody finished it, or with the account. What Stripe keeps for itself is between it and the person |
| Address on the ID | nowhere: asked of Stripe and compared | |
| Chats, tours, letters of intent | our tables | Both of the two have left. Before that what one wrote stays with the other, under "Deleted account" |
| Payments | Stripe, and the numbers in `IdentityCheck` and `SellerSubscription` | They stay, without a name here. Stripe's customer is deleted |
| What admins decided and opened | `AdminAuditLog` | It stays. Names, addresses and reasons go with the account |
| Notices, emails, job records | our tables | 180, 60 and 30 days, or with the account |
| Which terms they agreed to, and when | `User.termsVersion`, `termsAcceptedAt` | They stay |

Everybody else who gets something: Vercel (every request), Mapbox and Melissa (an address, never whose), Resend (the email address and
a text that names nobody), Sentry (errors without people, `error-reporting.ts`).

## Where things are

- `server/account/erase.ts`: `eraseAccount()` deletes somebody for good. The job "Delete closed accounts" does it 30 days after they closed
  it (`COMES_BACK_DAYS`), an admin with "Delete for good" on the person's page sooner, or after a suspension.
- `server/identity/forget.ts`: what Stripe deletes for us. `server/verification/old-papers.ts`: papers that nobody needs (`KEPT_DAYS`).
- `server/account/data.ts`: "Download" under "Your data" on `/account`.
- `lib/terms.ts`: the day the terms and the policy are from. Raising it asks everybody once to agree (`components/shell/new-terms.tsx`).

## Rules

- New data about people gets a line in the table above, a line on `/privacy`, a place in `eraseAccount()` and one in `myData()`.
- Stripe is asked first. When it can't be reached nothing is deleted here, and it is tried again: otherwise nobody would know
  any more what has to go there.
- The row of the account stays, empty, because chats of others point to it. It can't log in and is found by nobody.
- Nobody is deleted while a report about them or from them is open or their plan still runs at Stripe.
- A suspended account is never deleted by itself: the email is what keeps the person from coming back. An admin can, when the person
  asks for it.
- What is downloaded is only the person's own. What others wrote to them is the others', and so are reports about them.
- Deleting takes the data out of the running database. Supabase's backups forget it when they run out themselves.

## Somebody asks to see or delete their data

1. They write from the email of the account, or prove that it is theirs with a code from it. Never ask for an ID for this.
2. See it: "Download" on their account page. Delete it: they close the account, and an admin presses "Delete for good" when it should not
   wait for 30 days. Somebody who can't log in any more gets both from an admin.
3. What Stripe keeps for itself they ask Stripe for: privacy@stripe.com.
4. Answer within 45 days. Write down when they asked and when it was done, outside of this repository.

## Somebody has seen what they shouldn't

Speed counts, and so does not making it worse. California wants the people told within 30 days after it was found out, and its Attorney
General a copy of the letter when more than 500 are told (Civil Code 1798.82).

1. **Write down the time** and who found it. From here on note each step with its time, not in the public repository.
2. **Shut the hole.** One account: suspend it, which ends its logins at once. A key: make a new one at its provider, put it in Vercel, deploy,
   then end the old one. Our own code: go back to the deployment before. Everything: take the site down, it is only a site.
3. **Keep the traces.** Vercel and Supabase keep their logs for days only, so save them first. "Documents opened" in the admin history
   says who has looked at which paper.
4. **Find out** whose data, which kind, from when until when, and whether it was only possible or has happened.
5. **Call** the owner, and a lawyer the same day. Names with an ID number, an account number or a login are what the law is strictest about.
6. **Tell the people**, in plain words: what happened, which of their data, what we did, what they can do, whom to ask. Stripe and Supabase too,
   when it is about theirs.
7. Afterwards a test that fails without the fix.

## Easy to get wrong

- Messages, letters and reports can't be deleted: triggers hold them. Only `app_private.forget_deals()` may, for chats whose two sides are both gone.
- A row that has a file goes after its file was handed to `throwAway()`. Otherwise the file stays in the storage and nobody knows of it.
- A new table with a `userId` is not found by itself. `erase.database.test.ts` fills an account with everything and looks what is left.

# Section: Accounts and access

Getting in, staying in, the account itself, and the pages for people without one. Who may see what stands in `SECURITY.md`, access
for sellers and suspending in `admin-ops.md`.

## Where things are

- `server/account`: `actions.ts` for people outside, `settings.ts` for `/account`. `door.ts` is the only place that lets somebody in or
  out and that turns a refusal of Supabase into words. `sign-up.ts`, `codes.ts`, `links.ts`, `passwords.ts`, `addresses.ts`: one part
  each. `sides.ts`: adding buying or selling. `limits.ts`: how often. `notes.ts`: the sealed cookies that remember who waits for a
  code, who may choose a new password, and which emails have logged in here before. `jobs.ts`: forgets a sign-up that nobody
  confirmed for 30 days, and deletes closed accounts. `second-step.ts`: the login code of admins.
- `server/auth-client.ts`: how Supabase Auth is asked, always by our server and with its own key. `server/session.ts`: who is asking,
  with every request. `server/auth-intent.ts`: where somebody goes after logging in, also with
  what a guest had searched for.
- `components/auth`: `auth-frame.tsx` is the frame around the pages on the way in (their `layout.tsx`), `auth-page.tsx` the page in it and
  its loading state; `log-out-form.tsx` every way out. `components/account`, `components/guest`; `app/how-it-works/guide.tsx` and the pages for
  failures.
- `app/@overlay/(.)login` and `(.)signup`: logging in and signing up over the page. The walk `accounts`, and `supabase.test-helper.ts` for tests.

## Rules

- An account is its Auth UUID, never its email. An email that belongs to another UUID stops everything (`NEEDS_CHECK`, see below).
- Whether an email has an account is only told to its own mailbox (`SIGNUP_AGAIN`). On the page it is the same words and the same
  cookies after the same time for every address. When the mails of an hour are used up, Supabase says so to a new email and not to a
  taken one, so whoever hears it first makes it known to everybody for five minutes (`noMailLeft()`). The one exception: somebody who
  moves their own account to a taken email hears so, five tries a day.
- Mails to one address are counted for each kind of mail, so a stranger who signs up with somebody's email cannot use up the codes
  its owner needs for a new password.
- A suspension is only told to whoever has the password or a code.
- A code works in every browser. A link logs in only the browser that asked for it, anywhere else it wants the password, so nobody
  can be led into a foreign account. Opening a link changes nothing, because mail programs open them, too.
- Until an email is confirmed the last sign-up with it counts: its password, its name, its code. Once somebody has been inside, no way
  in changes the name, the roles or the password (`introduce()`, `proven()`).
- Tries are counted per visitor and email together, so guessing slows down the guesser and not the owner. The one count for an email
  from everywhere spares browsers that have logged in with it before. Opening a link counts, too, before it is looked up: its token is
  made from the email and the code, so it can be guessed like a code.
- An outage is never a wrong password. What was typed stays. A wrong password is selected, so the next letters replace it.
- A refused try belongs to its page: it goes with the first letter, and nobody hears of it on another one (`attempt` of `<ActionForm>`).
- "Buy, sell or both" is asked once, at sign-up. Whoever chose one side adds the other on `/account`, or on a page they were
  refused (`<OtherSide />`). `addSide()` in `sides.ts` is the only way, for oneself alone, and never takes a side away. Selling
  begins with the access of a new seller: whole profiles wait for the first verified home.
- Signing up, and choosing a side later, means being 18 and agreeing to the terms. Which ones is kept (`User.termsVersion`). When they
  change, whoever is logged in reads so at the bottom of every page until they agree (`personal-data.md`).
- Roles and names come from our tables, never from Supabase's `user_metadata`, and nobody becomes an admin by themselves, except
  in testing mode.
- A browser stays logged in for 60 days after the last visit. `authOf()` says so, because the library would keep it for 400.
- Logging out ends this session only and empties the browser's storage (`Clear-Site-Data`), as every new way of ending one's own
  session must. A new password ends all others.
- A page that may belong to another account of the same person says who is logged in and offers to change it (`<LoggedInAs />`). A page
  for the other side says so, too, instead of leading elsewhere.
- No email in an address. Every `next` goes through `safeInternalPath`.
- A form can arrive twice, because people press again when an answer got lost. So every action first looks whether its work is done.
  `again()` tests that.

## The login code of admins

Admins see everybody's papers, so their password alone opens none of that. Each login also takes a code from an app on their phone
(TOTP, kept by Supabase Auth). Until it was entered the account has no admin role anywhere: `getSessionUser()` leaves it out and says what is
missing (`adminStep`), and every admin page leads to `/login/code`, which also sets it up the first time. In testing mode nobody is
asked, because everybody is an admin then.

- Adding and resetting one is written down and mailed to the admin.
- A lost phone: another admin presses "Reset login code" on the person's page, which also logs them out. The only admin there is has it deleted
  by hand in Supabase, under Authentication, Users, and sets up a new one. Keep two admins.
- Supabase wants the code before such an account changes its password or email. The pages say so.
- On this computer `npm run dev -- code` prints the code for the test admins.

## Logging in over the page

A link to `/login` or `/signup` opens a dialog over the page it stands on, and Back closes it; loaded anew they are pages of their own.
Between the full pages use `<AuthLink>`, which knows where it stands, or the dialog opens over the login page. A page that cannot be
shown without logging in goes through `logInAgainFor()`: there is nothing left to open a dialog over. So does whoever is logged in by
now and presses "Log in" in an old tab: a private page has no place in the frame for guests.

The title says what somebody logs in for, from the page they are going to: a new private page gets its line in `what-for.ts`. Each
field has room for one line below it from the beginning (`fields.module.css`), so keep hints and messages to one line on a phone, and
nothing moves. Enter goes to the next empty field and sends the form from the last one (`enter.ts`).

## Limited name identity

Others see the first name, the last initial and a code of 12 characters: "Maya R.", `7C4E2A91B6D0`. The code is made from the UUID; it
tells two Mayas apart and proves nothing. A name has only letters, hyphens, apostrophes and periods. Whoever signs up with one word is
asked once for a last name, because the ID check compares the two. Sent again it is enough, and is shown as it is; "Dr.", "Jr." and
"III" are left out while two other words remain. Without a usable name it says "Member". The full name only
ever reaches the other party of a letter of intent. Once it stands on papers that wait or were checked, only we can change it.
`lib/public-identity.ts`, `server/public-identity.ts`.

## What has to be set in Supabase

| Setting | Value |
| --- | --- |
| Mail | our own sender (SMTP); one mail a minute per address |
| Templates for sign-up, new password, new email | the code `{{ .Token }}`, and the link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=` with `signup`, `recovery` or `email_change`. They say that the code also works on another device, after logging in, and that nobody at LiberDoor asks for it |
| Site URL and redirects | `SITE_URL`, and `SITE_URL/auth/callback` |
| Email | "Confirm email" on, 8 digits, good for one hour, both mailboxes confirm a new address |
| Bot check (CAPTCHA) | on: Turnstile with Cloudflare's test key `2x0000000000000000000000000000000AA`, which nobody passes. Our server does not need it, because it asks with the secret key. Everybody who asks Supabase directly is refused: no sign-ups, logins or mails past this site, and a stranger does not learn who has an account. Somebody who is logged in can still ask Supabase whether an email is taken, and only its own limits hold that back |
| Passwords | at least 12 characters, no rules about their kind, leaked ones refused |
| Multi-factor | "App authenticator (TOTP)" on, or no admin gets in once testing mode is off |
| Changing a password | only with the present one (`security_update_password_require_current_password`), or somebody at an open laptop could go past our form. After a code from the mail nobody is asked. By hand in the project: `config.toml` has no line for it, and `npm run readiness` cannot see it |
| Notes to the owner | "Password changed" and "Email changed" on |
| Data API | off. Nothing here uses it. Should it ever be on again, the shut schema `public` still keeps strangers out (`database.md`); `npm run readiness -- --launch` tries it |
| Realtime | "Allow public access" off: only channels with a policy. Otherwise strangers can use up the project's connections and messages |
| Limits | "IP address forwarding" on, which needs a key that starts with `sb_secret_`: then Supabase counts the visitor and not our server, and its limits stay as they are. Without it they have to be raised, for guesses past this site, too. Only the mails per hour have to be raised in any case |

## Closing an account

- `closeAccount()` in `server/admin/accounts.ts` is what the person can do themselves on `/account`. It works like a suspension they
  chose: logged out everywhere, found by nobody, open invites and chats ended. `CLOSED` in `server/account/door.ts` is the reason that is
  noted, and the login says so instead of "suspended". `whatCloses()` tells the person before what of theirs ends, so whatever else
  closing ends has to be named there.
- Closing it is no way around a suspension: the admin who decides a report can still suspend them, and that reason takes the place
  of `CLOSED`.
- For 30 days an admin can restore the account from the person's page when they ask for it. Then everything personal is deleted by itself
  (`personal-data.md`). The mail about closing it names the day.
- An admin cannot close their own account while they are one, except in testing mode, where everybody is.

## By hand

Never change a UUID, never ask for a password or a code.

- **An email that belongs to an older account:** note `account_recovery_started` for the original UUID, let the person prove that it is
  theirs with something they cannot edit, give back access to that UUID, then `account_recovery_completed` or `_denied`.
- **Deleting for good** is never done by hand, neither in the tables nor in Supabase: "Delete for good" on the person's page does all of it.
- Never undo `20260709000016_harden_auth_identity_ownership`, whatever the emergency.

## Easy to get wrong

- Supabase itself keeps the first password of an unconfirmed email, which may be a stranger's. `undoSignUp()` takes it away before the
  email is confirmed, `lockOut()` when somebody confirmed it in that very moment.
- An admin change of email or password makes every open code useless. A code page that goes on by itself, because the link was opened
  elsewhere, does that to a code for a new password, and Supabase sends no other one for a minute.
- On a fresh load a `loading.tsx` can stay for 300 ms although the page is ready. What is above the fold has to stand in the same place
  in both, so change `AuthLoading` with the forms.
- Locally accounts are confirmed at once, one code is enough for a new email, and no mail leaves. Supabase keeps only a hash of email
  and code, so the walk replaces it with that of a code it knows (`codeOf`).

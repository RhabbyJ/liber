# Production Decisions

What must be true before LiberDoor opens to the public, and the decisions that stand. Scope is in `V1_DEFINITION.md`, direction
in `CEO_ROADMAP.md`.

`npm run readiness -- --launch`, or the GitHub workflow "Ready for launch?" with production's settings, checks everything
below that a script can check.

## Where production stands

The rebuild and its migration `20261224120000_rebuild_domain_model` went live on 2026-12-26.

- How the live site is set at the moment is not written here, because this repository is public. The owner knows it, and
  `npm run readiness -- --database --launch` with production's settings says it.
- The clock calls once a minute, which needs Vercel Pro; on a lower plan every deploy fails.

## Before the public launch

Access

- Turn testing mode off. Homes, badges and sellers that only it had approved fall back by themselves within a minute. Then open
  `/admin` and press "Keep only me" in the red line; whoever else should stay an admin gets "Keep as admin" on their page first.
- Delete the demo and test accounts. What testers approved, for each other or for themselves, still counts: whoever stays needs
  a new decision. So do the IDs they looked at by hand (`identity.checked` in the history). `npm run readiness -- --launch` counts what no real admin has approved.
- Replace `*` with the reviewed members for messages and letters of intent. Both people of a chat must be on the list.
- Name at least two real admins. Without testing mode each one needs a login code from their phone, set up at the first login
  (`docs/sections/auth-access.md`), and the second one is the way back in for the first.
  Do it on the day testing mode goes off: whoever logs in first with an admin's password sets up the code. Before that, no account
  may have one (`auth.mfa_factors` is empty).
- In Supabase: every line of "What has to be set in Supabase" in `docs/sections/auth-access.md`, and ES256 as the current
  signing key. Without "Confirm email" anybody signs up with somebody else's address. Without the templates nobody sees a code
  and only the link works, in the same browser. Without the bot check strangers go past this site: they try passwords, have
  mails sent and find out who has an account. Without "IP address forwarding" a few people at once lock everybody out.
- On a staging project: an address that was deleted and used again gets nothing of the old account, a suspended person is
  signed out everywhere, and a failed sign-out is tried again.

Papers

- Nothing is left to do. Since December 2026 the server keeps pictures it draws of a paper and deletes the file that was sent
  (`docs/sections/verification-documents-badges.md`). That took the place of the malware scanner planned before: papers are open with
  testing mode off, too. A scanner can still be added in front of it, but no text may say that files were scanned.

Payments, ID checks and plans

- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` of LiberDoor's own Stripe account, with Identity switched on there. The webhook goes
  to `/api/stripe/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `identity.verification_session.processing`, `.requires_input`, `.verified`, `.canceled`, `charge.refunded`,
  `charge.dispute.created` and `customer.subscription.created`, `.updated`, `.deleted`. A restricted key also needs to write
  products, prices, subscriptions, checkout sessions, verification sessions, customers (to delete them) and the customer portal, and to
  read payment intents and invoices.
- In Stripe's settings for billing: retry a failed payment for two weeks, and let Stripe mail receipts and expiring cards.
- One whole check with a real card and a real ID, one month of a plan that is then cancelled, and the refund of both. Our tests only know a stand-in for Stripe.
- A test key lets anybody through without a real ID, so with one no home is verified by itself. The day the live key comes, every
  check, badge and plan from the test key stops counting by itself.
- Counsel answers first whether a monthly price for reaching listed buyers needs a real estate broker license in California, or falls
  under its rules for advance fees. Then the words for refunds and for the monthly renewal.
- Stripe says in writing that a badge, and letting only checked people write to each other, is a use of Identity it allows: its terms
  forbid using the result to decide who may get housing. Counsel looks at the same question.

Messages and letters of intent

- Counsel approves the ready-made openings and replies, the mail texts (and whether they need a postal address), the rules for
  reports, the fields and wording of the letter, and how long chats, letters and papers are kept (`docs/sections/personal-data.md`).
- **Terms of use and a privacy policy** are at `/terms` and `/privacy` (`components/legal`), agreed to at sign-up. They say what
  LiberDoor does today, and no lawyer has read them. Counsel does, and adds the company's legal name and address. A change that matters
  to people also raises `TERMS_VERSION`, which asks everybody to agree.
- Somebody works the report queue, and somebody reads `LIBER_SUPPORT_EMAIL`, where replies to our mails go. People who don't want to
  take a selfie for Stripe write there too, and an admin looks at their ID on a call. Without that address nobody is offered it.
- The release list in `docs/sections/loi-negotiation.md`.

Operations

- A verified sender, and one real mail of every kind seen in a mailbox. The moment `RESEND_FROM_EMAIL` is set, everything from
  the last two days that is still true and unseen goes out, also to the real addresses of testers, at most one mail for each
  topic and person.
- Somebody hears of it when `/admin/health` shows a problem: the clock, a job, waiting mail.
- What to do after a leak is in `docs/sections/personal-data.md`: whoever is called first has read it. Spending alerts at every provider, few people with access to them, and a restore that was tried.
- A second Mapbox key for the address search (`MAPBOX_LOOKUP_TOKEN`), so that the one everybody can read in the map only works
  on LiberDoor's own address.
- Credentials that were ever in a shared archive are changed. `npm run scan` reads what is in the repository, not what is kept
  elsewhere.
- Supabase's advisors, also after every change of the schema. Known and left alone because Supabase owns them: the table
  `spatial_ref_sys`, PostGIS in `public`, and three `st_estimatedextent` functions. Browsers have no way into that schema.
- The old public bucket `profile-photos` is deleted. Nothing reads it since profile photos are gone; count its files first.
- The whole way of a buyer and a seller on the final build, by hand: computer, phone, keyboard only.

## Rules that stand

- A seller sends at most 25 invites in 24 hours, and as many in 30 days as the plan has. An invite waits 48 hours.
- What a plan has and costs is in `V1_DEFINITION.md`. Other numbers are the owner's decision.
- Messages: 20 a minute, 120 an hour in one chat, 500 a day. Mail about an unread message waits 10 minutes and never
  quotes it.
- Photos of a home are for its owner, an admin, and a buyer with a deal about it.
- Every deployed environment has its own `AUTH_RATE_LIMIT_PEPPER` (32 characters or more) and `CRON_SECRET`.
- ZIP areas are the Census Bureau's approximation. Keep the released data in `data/geography` and its checksums.
- The checks fail on known holes: moderate or higher in what ships, critical anywhere.

## Still to decide

- Owner: whether making somebody an admin needs a second person, how much abuse triggers a review, who works reports and
  approvals, when the launch group grows.
- Owner and counsel: whether 30 days are right for papers that no longer count and for closed accounts. Both are deleted by themselves
  then (`docs/sections/personal-data.md`).

## Owner's list

A lender for the pre-approval badge and a simpler pre-approval, and notes from daily use. Do not
fake partners, lenders or badges.

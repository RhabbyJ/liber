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
  a new decision. `npm run readiness -- --launch` counts what no real admin has approved.
- Replace `*` with the reviewed members for messages and letters of intent. Both people of a chat must be on the list.
- Name the real admins. Give them a second factor, with a tested way back in.
- In Supabase: every line of "What has to be set in Supabase" in `docs/sections/auth-access.md`, and ES256 as the current
  signing key. Without "Confirm email" anybody signs up with somebody else's address. Without the templates nobody sees a code
  and only the link works, in the same browser. Without the bot check strangers go past this site: they try passwords, have
  mails sent and find out who has an account. Without "IP address forwarding" a few people at once lock everybody out.
- On a staging project: an address that was deleted and used again gets nothing of the old account, a suspended person is
  signed out everywhere, and a failed sign-out is tried again.

Papers

- **Private malware scanning.** Until it exists, production without testing mode takes and shows no papers. Chosen: OPSWAT
  MetaDefender Cloud v4 with paid private processing, never its public scanning. Needed first: the contract with where data
  is kept, for how long and when it is deleted, and the key. Then: each finished upload waits as "being checked" and reaches
  an admin only when the scanner has cleared exactly that file; an unsafe or unscannable one is refused, removed, and told to
  its owner; a scanner that does not answer shows on the health page. Never a made-up clean result.

ID checks

- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` of LiberDoor's own Stripe account, with Identity switched on there. The webhook goes
  to `/api/stripe/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `identity.verification_session.processing`, `.requires_input`, `.verified`, `.canceled` and `charge.refunded`.
- One whole check with a real card and a real ID, and its refund. Our tests only know a stand-in for Stripe.

Messages and letters of intent

- Counsel approves the ready-made openings and replies, the mail texts (and whether they need a postal address), the rules for
  reports, the fields and wording of the letter, and how long chats, letters and papers are kept. 24 months is only a
  proposal; nothing is deleted by itself.
- **Terms of use and a privacy policy.** LiberDoor has neither, and no page asks people to agree to one. Counsel writes them; then
  they get their pages, a line at sign-up and a link in the footer.
- Somebody works the report queue, and somebody reads `LIBER_SUPPORT_EMAIL`, where replies to our mails go.
- The release list in `docs/sections/loi-negotiation.md`.

Operations

- A verified sender, and one real mail of every kind seen in a mailbox. The moment `RESEND_FROM_EMAIL` is set, everything from
  the last two days that is still true and unseen goes out, also to the real addresses of testers, at most one mail for each
  topic and person.
- Somebody hears of it when `/admin/health` shows a problem: the clock, a job, waiting mail.
- What to do in an emergency, spending alerts at every provider, few people with access to them, and a restore that was tried.
- A second Mapbox key for the address search (`MAPBOX_LOOKUP_TOKEN`), so that the one everybody can read in the map only works
  on LiberDoor's own address.
- Credentials that were ever in a shared archive are changed. `npm run scan` reads what is in the repository, not what is kept
  elsewhere.
- Supabase's advisors, also after every change of the schema. Known and left alone because Supabase owns them: the table
  `spatial_ref_sys`, PostGIS in `public`, and three `st_estimatedextent` functions. Browsers have no way into that schema.
- The old public bucket `profile-photos` is deleted. Nothing reads it since profile photos are gone; count its files first.
- The whole way of a buyer and a seller on the final build, by hand: computer, phone, keyboard only.

## Rules that stand

- A seller sends at most 25 invites in 24 hours. An invite waits 48 hours.
- Messages: 20 a minute, 120 an hour in one chat, 500 a day. Mail about an unread message waits 10 minutes and never
  quotes it.
- Photos of a home are for its owner, an admin, and a buyer with a deal about it.
- Every deployed environment has its own `AUTH_RATE_LIMIT_PEPPER` (32 characters or more) and `CRON_SECRET`.
- ZIP areas are the Census Bureau's approximation. Keep the released data in `data/geography` and its checksums.
- The checks fail on known holes: moderate or higher in what ships, critical anywhere.

## Still to decide

- Owner: whether making somebody an admin needs a second person, how much abuse triggers a review, who works reports and
  approvals, when the launch group grows.
- Owner and counsel: how long papers are kept after they were used, withdrawn or refused, and how an account is deleted for
  good. Until then neither happens by itself: `docs/sections/auth-access.md`.

## Owner's list

A lender for the pre-approval badge and a simpler pre-approval, and notes from daily use. Do not
fake partners, lenders or badges.

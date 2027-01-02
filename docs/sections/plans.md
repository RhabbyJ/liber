# Section: Plans for sellers

A seller pays every month for room for more homes and invites, until they cancel. What a plan has and costs is in
`docs/product/V1_DEFINITION.md` and in `packages/validators/src/plans.ts`, nowhere else.

## Where things are

- `packages/validators/src/plans.ts`: `PLANS`, the only place with numbers and prices. `/pricing`, the limits and Stripe read it.
- `server/plans/plans.ts`: which plan somebody has (`planOf`), what it allows (`limitsOf`), the way to Stripe (`planPage`), and
  writing down what Stripe says (`write`). `jobs.ts` looks after what no message told us.
- `server/plans/offer.ts`: our prices and the page to manage a plan, as Stripe has to know them. Both are made there by the code
  the first time they are needed. Nobody sets them up by hand, in the dashboard or for a new account.
- `app/pricing`: the page for guests, sellers and whoever comes back from Stripe. `components/plans/plans-link.tsx` leads there and back.
- `server/homes/add.ts` and `server/invites/limits.ts` are the two places that refuse something because of a plan.

## Rules

- Stripe runs the subscription: it charges, tries a declined card again, and has the pages for the card, the bills, another plan and
  cancelling. `SellerSubscription` is a copy of its last answer, one row for each subscription.
- A message from Stripe, a seller who comes back and the job do the same: ask Stripe how it stands and write that down. Nothing in
  an address or a message is believed. `readAt` keeps an older answer from replacing a newer one.
- One page to pay is open at a time (`User.planCheckoutId`): before another one opens, the former is shut.
- Whoever has a plan changes it at Stripe and never buys a second one beside it. Paid on two pages at once, the older one is ended
  and we get an error report, because only a person can give that money back.
- After a declined card a plan is kept for 14 days (`GRACE`). Then the job ends it, whatever is set at Stripe.
- A full refund of a bill of this month ends the plan at once, and so does any dispute. A refund for an earlier month changes nothing.
- An account that is closed or suspended is not charged again: the job cancels its plan within half an hour.
- `isLive` keeps apart what was paid with a test card. Those plans count only while the site has a test key.
- Nothing is taken from anybody when a plan ends. `limitsOf` is asked only when a home is added or comes back, and when an invite is sent.
- Invites are counted from the invites, under a lock for each seller. One that ran out without an answer does not count against
  the plan, and all count against the 25 a day.
- Without Stripe's keys everybody has room for `MAX_HOMES`, `/pricing` is a 404, and no page speaks of plans.
- A plan has nothing to do with trust: no badge, no order of a list and no private fact may depend on one.

## Easy to get wrong

- A new price in `PLANS` is for new sellers. Whoever has a plan keeps their old price until they change the plan.
- What a plan costs, that it renews and how to cancel are said before paying, in the first mail, once a year (`remindYearly`) and in the terms:
  California's rules for automatic renewals. Change them together. These two mails are the only ones of ours that name an amount.
- Nobody gets to Stripe's page without having ticked that the card is charged every month (`components/plans/get-plan.tsx`, and again in
  `planPage`). Stripe keeps when they did, in the subscription's metadata (`agreed`).
- The refusal and the page before it have to agree: what a page offers comes from the same `limitsOf`. `components/plans/no-room.tsx`
  is for a list that is full: the first plan with room for one home more, or how many to archive.
- A discount code made in Stripe works for the plans and for the ID check alike, unless it is limited to one product there. Also limit
  how often it can be used, and for how many months.
- `until` is not when a plan stops: a renewal that we hear of late takes nothing away for two days (`LATE`).

`ID_CHECKS=1 npm run journey` begins, changes, cancels and loses one, `server/plans/plans.database.test.ts` holds the rules. The
stand-in `scripts/local/stripe.mjs` renews, declines, refunds or ends a plan with a POST, see its first lines.

# Section: Plans for sellers

A seller pays once for a pass and has room for more homes and invites for some months. What a plan has and costs is in
`docs/product/V1_DEFINITION.md` and in `packages/validators/src/plans.ts`, nowhere else.

## Where things are

- `packages/validators/src/plans.ts`: `PLANS`, the only place with numbers and prices. `/pricing`, the limits and Stripe's page read it.
- `server/plans/passes.ts`: which plan somebody has (`planOf`), what it allows (`limitsOf`), buying one (`buyPass`, `takePass`) and the
  way back after a refund. `jobs.ts` reminds a week before the end.
- `app/pricing`: the page for guests, sellers and whoever comes back from Stripe. `components/plans/plans-link.tsx` leads there and back.
- `server/homes/add.ts` and `server/invites/limits.ts` are the two places that refuse something because of a plan.

## Rules

- One payment is one `SellerPass`. The message from Stripe and the seller who comes back ask the same question, whether that page was
  paid, and the number of the page is unique. Nothing in an address or a message is believed.
- Money is never taken again: Stripe's page has the mode `payment`, and no card is kept.
- Time is never lost. A pass begins after the last one of its plan or of a bigger one, and smaller ones move behind it (`moveOthers`).
  A refund or a dispute takes a pass away and moves the others back by the time it still had.
- `isLive` keeps apart what was paid with a test card. Those passes count only while the site has a test key.
- Nothing is taken from anybody when a pass ends. `limitsOf` is asked only when a home is added or comes back, and when an invite is sent.
- Invites are counted from the invites, under a lock for each seller. One that ran out without an answer does not count against
  the plan, and all count against the 25 a day.
- Without Stripe's keys everybody has room for `MAX_HOMES`, `/pricing` is a 404, and no page speaks of plans.
- A pass has nothing to do with trust: no badge, no order of a list and no private fact may depend on one.

## Easy to get wrong

- The refusal and the page before it have to agree: what a page offers comes from the same `limitsOf`.
- Months are of the calendar: a pass from January 31 ends on the last of February (`monthsLater`).
- A discount code made in Stripe works for the passes and for the ID check alike. Limit how often it can be used.
- Lock the account's row first. Two payments at the same moment would otherwise both begin now.

`ID_CHECKS=1 npm run journey` buys one, `server/plans/passes.database.test.ts` holds the rules.

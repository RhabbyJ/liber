# Section: Search

At `/` sellers search buyers the way people elsewhere search homes: filters above, the map on the left, the list on the right.
Everybody gets the same page and the same numbers. What differs is how much of a buyer it shows. The map itself is in
`maps-geocoding.md`, places are in `areas.md`.

## Where things are

- `packages/validators/src/search-query.ts`: the address of a search, read and written in this one place.
- `server/search/demand.ts`: `searchDemand(viewer, query)`, the one search. `demand-query.ts` is its SQL, `match-sql.ts` holds the
  rules of `lib/match.ts` for the database, `cards.ts` and `previews.ts` make the cards, `pins.ts` the numbers on the map.
- `app/(map)/page.tsx` draws the first answer on the server. From then on `components/search/use-answers.ts` asks `/api/search`.
- `components/search`: `search-page.tsx` puts everything together, `use-address.ts` moves the address, `toolbar.tsx` holds the
  filters, `use-draft.ts` what is being typed in them, `results.tsx` the list. `<BuyerCard>` and `<SavedSearches>` are used by
  other pages as well, and `price-bars.tsx`, the buyers at every price, also where a seller sets the price of a home.
- `lib/search-facts.ts` decides what a search says about the home, `lib/search-words.ts` and `lib/search-text.ts` put it in words.
- `server/search/saved-searches.ts`, `saved-actions.ts` and `jobs.ts`: saved searches and their alerts.

## Who sees what

- Approved sellers and admins get whole cards. Everybody else gets previews: first name and initial, places, a budget rounded to
  $50,000, the wishes and the badges. No id, no picture, no note, nothing about paying or timing. A guest's card opens "Create
  account", which leads back to this search, to the top of the list. For a seller without access a card, and a row in the panel of
  a pin, says what is missing and leads there (`step-dialog.tsx`), as does the note over the list. Both ask `sellerStep()` in
  `server/buyers/seller-step.ts`. For whoever only buys a card is no link.
- For previews the search itself counts with the rounded budget, in the filter, the curve and the order, and ignores the filters
  for paying and timing. So no row of questions finds out more than the card says. Never add a filter for something it hides.
- A buyer reads one line before the title: what comes next for them (`nextForBuyer()` in `server/invites/next.ts`), why sellers
  do not find them, or that these are buyers like them and homes come by invite. Whoever buys and sells and still has both
  the profile and a home before them reads it in one note.
- Over the list stands what those who fit are like together, as Zillow says it over the homes of a town: the budget in the
  middle, who can buy within three months, who is new this week (`crowd`). Only for five or more, and for previews without the
  time, or two searches side by side would tell what a card hides. With fewer the line says who is counted.
- An approved seller who has chosen nothing reads over the list how many buyers fit the home they used last, with the way to them.
- Guests get the first 4 and no other pages. Signed-in people without approval page through all of them.
- Nobody meets themselves, people they hid, or anybody on either side of a block.
- A seller meets at most 500 different buyers a day (`shown.ts`), so nobody copies the directory. The list then ends with the last
  of them and says so. Admins have no such limit.

## How it counts

- The filters describe the seller's home. A buyer fits when every wish they named is met; what the home does not say counts
  against nobody. A close match misses exactly one wish by a little: `matchColumns` says how little, and the card by how much.
- When nobody fits, the list goes on with up to twelve who want the chosen place, or one the home lies in or next to, and miss more
  (`others`), the least far off first. They pass the filters about the buyer, count nowhere and are no matches: each card says
  what misses. Beside "No buyers fit yet" stands the one change that brings the most, for the price with what these buyers pay.
- "Best match" and "Recently active" put who names the chosen place before who names a larger one around it. The card says the
  place that was asked for first, and "San Fernando Valley, including Glendale" where only the larger one was named.
- With a home chosen the number says how many of those who fit are invited to it already, and "Best match" puts them last.
- `?home=<id>` fills the filters from a home of one's own. A value given by hand wins, and "any" leaves one out of the comparison.
  The home's own place is then the wish; `area` narrows further.
- What a home of the chosen type does not have is not asked for: land has no bedrooms, a condo no lot. It leaves the address and
  comes back with the type (`withChange`).
- "Not invited yet" (`invited=no`) leaves out whom the seller has invited, however that went: with a home chosen for this home at its
  present address, otherwise for any. Cards and order stay the same.
- Los Angeles County as a place is the same as no place.
- One of the chosen ways to pay is enough, but all chosen badges are needed, and one about money only counts up to the price its
  paper covers. Who is flexible about the time is never too late.
- The list shows who wants a place on the visible piece of the map (`total` of `all`). Pins depend neither on that nor on the
  chosen place.
- Everything is in the address. A part that makes no sense is left out and the page says so.
- "Active" orders by the day, as the cards say it, and then by what stands still. Otherwise whoever comes online while somebody
  reads the first page would push others onto the second.
- The same filters are the same saved search, whatever the order or the page (`searchKey`). New in it is who came in or changed
  since it was last looked at, whom it did not find then and whom the seller never invited. Everybody it shows is written down
  (`SavedSearchHit`), so the number on the list, the bell and the mail mean the same. The list of saved searches follows an alert
  by itself, and whoever comes back from one of them sees that nothing is new in it any more.
- An alert goes out daily from 8:00 in Los Angeles or at most every 15 minutes, and only when a buyer came whom none has told
  about. Its number counts everybody who is new since the seller was there, because it takes the place of an unread older one.
- A home that is ready has such a search from the moment of its approval (`watchHome`), daily, and never a second one: whoever has
  switched it off is not told again after another approval.
- The menu leads back to the search as it was left, without the piece of the map (`lib/last-search.ts`). It is kept in the browser for
  one person and goes when somebody else, or nobody, is logged in.

## Easy to get wrong

- With a buyer open over the map this page stays mounted, and `useSearchParams()` gives the buyer's address. Read it only while the
  path is `/`.
- Next.js draws the old page inside its own `popstate` listener, before any of ours runs. What Back has to do is therefore worked out
  while drawing (`turn` in `use-address.ts`: it closes what lies open over the page) or kept in the step of the history (the place
  in the list, `use-list-scroll.ts`). Keep `...history.state` when you write there.
- What is typed counts after a pause, or when its panel closes. That is when the mouse goes down, so the address has it before a link
  is pressed. After Back it counts no more (`lib/use-later.ts`).
- Back brings the page as it once came, so `first` may be old. `answers.ts` keeps the later answers, of one person only. Only the
  newest counts, and a failed one leaves the last good list in place.
- Somebody else can log in to this browser while the page is open. Every question to `/api/search` says whose page asks, and `ask()`
  gives null when that is over, or when the account was approved since: `router.refresh()`, and nothing of the answer is shown.
- The title says what is asked for now, the numbers what the last answer found. While the next one is on its way they stand dimmed
  for less than a second and then make way; after a failure there are none (`current` and `fading` in `use-answers.ts`).
- `canMeet()` in `match-sql.ts` says whom somebody can meet. Its buyers are those of the view `app_private.listed_buyers`, written
  out for speed. Change both.
- `lib/match.ts` and `match-sql.ts` have to say the same. A test compares them.

## Speed

`SEARCH_SPEED=1 npm run test:database -- server/search/speed` adds 25,000 buyers, takes them back, and fails when a search takes four
times as long as usual. What is usual stands beside each case: at most 300 ms, and 420 for all homes of a seller with 50 of them. The
first look at a saved search writes down everybody who fits, after the answer: 0.6 s when that is all 25,000, later 0.1 s.

`npm run journey -- search` walks through all of it, `server/search/*.database.test.ts` hold the rules.

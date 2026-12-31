# Section: A buyer's page, Saved and Compare

A seller reads a buyer the way people elsewhere read a home: the budget, what they look for, how one of the seller's own homes
fits, one button to invite, and at the end a few others who look for the same. `/saved` keeps the ones worth coming back to,
finds the ones opened lately, and puts two to four of them side by side.

## Where things are

- `app/buyers/[buyerProfileId]`: the page. `app/@overlay/(.)buyers`: the same page over the one it was opened from. Both draw
  `buyer.tsx`.
- `server/buyers`: `access.ts` decides who may open whom, `opened.ts` how many in a day, `buyer-page.ts` reads everything for
  the page, `saved.ts` the lists, `similar.ts` who looks for the same, and `fit.ts` says what fits better.
- `server/buyers/actions.ts`: a seller reports the page to the admins, together with what it says then (`profileWords`).
- `server/search/marks.ts`: saved, hidden, opened and noted, one row for each seller and buyer, with what the buyer wanted when
  the seller last looked. The browser changes them at `/buyers/<id>/marks`; `components/buyer/marks.ts` holds what was done
  since the page was loaded, and `notes.ts` what was typed and has not arrived, also in a buyer's own notes about homes.
- `/buyers/<id>/current` answers with the page as it is now, and `CurrentPage` holds the newest answer for everything on it. A 404
  means that the buyer is gone for this seller.
- `components/buyer`: `buyer-page.tsx` puts the page together, `buyer-view.tsx` is the part buyers see of themselves as well,
  `fit.tsx` compares the home, and `invite-offer.ts` decides what the invite card offers.
- `components/saved`: the lists, the comparison (`compare-rows.ts`: what differs) and their addresses (`saved-address.ts`).
- `lib/match.ts` compares a home with the wishes, `components/home/match-list.tsx` shows it, and `lib/search-trail.ts` knows the
  list a buyer was opened from.

## Who sees what

- Approved sellers and admins open buyers. A buyer who paused, is suspended, was hidden by the team, is blocked on either side or
  never existed gets one and the same answer. A seller who is not approved yet reads why instead, and whoever only buys that the
  page is for sellers, for every address alike.
- A buyer who paused still opens for a seller with something unfinished between them, without a new invite.
- A seller who blocked the buyer themselves reads that, with the way to everybody they blocked. That the buyer did it is never said.
- Marks belong to whoever made them. Buyers get a number from `viewsOf`, never names.
- A page counts as opened when an approved seller had it on the screen, not when a link loaded it ahead. Visits of admins are not
  kept, so they have no Viewed.
- At most 200 different buyers opened in 24 hours, so nobody copies the directory. The ones opened today stay open, and the page
  leads to them and names when the next one opens. Pages that were loaded and never shown have a limit of their own, and similar
  buyers count for the 500 shown a day. Admins have no limit, and a way from the page to the person at the desk.
- In Saved, Viewed and Hidden, somebody who is not looking now keeps their name and the seller's note, nothing else. Why is never
  said. People the seller blocked stand only on the list of blocked people.

## How it decides

- The page starts with the home in the address, where the invite form leaves the one that was offered, else the one something is
  open for, else the one the buyer says they are still interested in, else the one used last, else the best fitting one that can
  invite. A home one of the two said no to comes last. An invite that ran out or was taken back is not a no. Saved, Viewed and
  Compare use the home used last as well.
- What fits better goes by how far off a home is: a place elsewhere counts as three wishes, the price more the further off it is,
  every other wish as one. Then more wishes known to fit, then nice-to-haves. The search sorts by the same number. Among the homes
  of one seller, what a home does not say counts against it too. Fit is about the home, never the person.
- The invite card offers exactly one thing: add a home, finish it, open the chat, invite, or it says why not now. The comparison
  says once for all of them what the home needs first, and has no "Invite" until then.
- Under the button stands that the first invite needs an ID check, and its price, as long as the seller has none (`checkAhead()`).
- First comes what decides: the budget, money and timing, the buyer's own words. Then how the home fits: what misses, or what the
  home does not say, stands open, and the wishes that fit are folded into one line.
- Every wish is said once. With a home, the comparison says it, and "What else Maya looks for" has only what that leaves out.
- The short code stands beside a name only where it tells two people apart: in the comparison, on the list of who is gone, in the
  details of a chat, and in one's own account.
- News: the buyer changed a wish, or came back from a pause, after this seller last opened them. Both move `criteriaChangedAt`.
  Each visit keeps the highest price and the places as they were on the screen, so the page can say "Since your last visit: up to
  $900,000, was $850,000 · Altadena is new" and a card "Was up to $850K". Of everything else it only says "Updated". Opening them
  ends it, and an open page goes on saying it until it is left. That somebody was opened before is no news: only the list
  Viewed says it.
- When another home of the seller's suits the buyer clearly better than the chosen one and can be offered, the invite card names
  it, and one press goes on with it (`otherHome`). The page itself never switches.
- Viewed: whoever was opened in the last 30 days, and longer when the seller wrote a note, at most 300, by day. A card keeps its
  place while the list is open.
- From 25 buyers on, Saved and Viewed have "Find by name or note". It looks through the whole list in the browser, and what is
  typed never gets into an address.
- The arrows go through the whole list, also the part that is not on the page yet: Saved and Viewed know every id, and a search is
  read on from its `request`. Every press counts, however quick, and a key held down is one press. Whoever closes a buyer is at
  the card of the one they saw last; the list grows as far as that.
- Similar: one of the same places, one of the same kinds of home, and budgets that overlap, the one top at most half as much again
  as the other. At most four, first the ones the chosen home fits. It goes by wishes and by nothing about the person.
- A note saves itself while somebody types. What did not arrive is kept on this computer for that person and sent again, also from
  another page or after the browser was closed; after the session has ended the login opens beside the page. A note that another
  device changed meanwhile keeps both texts.
- Saved and hidden exclude each other. Taking a mark back always works, whatever became of the buyer, and an undo puts somebody
  back in the same place of the list. Whoever is hidden leaves an open comparison too.
- The buyer's page and the comparison write amounts to the dollar, cards and the map in short.
- Sorting, the length of a list and the chosen buyers are in the address, so a reload and the way back keep them.

## Easy to get wrong

- While a buyer is open over a list, `usePathname()` and `useSearchParams()` give the buyer's address to the list as well.
- No `router.refresh()` on a page that can lie over another one. After Back to it Next.js no longer knows which page is below and
  loads the whole site anew. So the buyer's page reads itself again (`useFreshPage` with `read`), and the list below waits until
  it is shown.
- The server cannot tell a page that is loaded ahead from one that is shown. Whatever should happen once belongs in an effect, and
  similar buyers are read by the browser near the end of the page: everybody in the answer counts as shown.
- A similar buyer opens one step further in the same place, so several lists are on the way (`rememberTrail`), and `steps.ts` asks
  the browser's history which of them Back leads to. A buyer who fills the whole page leads back only to a list: two similar ones
  would lead to each other for ever.
- `similar.ts` asks for one buyer at a time whether they can be found (`OFFSET 0`). Joined with the whole view, the database reads
  everybody again for each of them.
- A heart reacts before the server knows. Other tabs wait until it does, and so does a list before it is read again (`onceSent`):
  an earlier answer would lack whoever was saved. Of two answers the one with the later `changedAt` counts, whatever order they
  come in: the same person may have gone on with another device. That goes for a card too, to the millisecond (`useAway`). A
  list of ids goes by what was done after it was made (`asOf`), and five seconds before, when a press can have been on its way
  (`useMembers`).
- `marksOf()` answers with `seen` for `newsOf()`. It is not for the browser.
- `<BuyerView>` has to do with an unfinished profile: every fact can be missing, and what is missing is left out.
- The names above the comparison are a second box that follows the table sideways, so that they can stay at the top of the page.

`npm run journey -- buyers` walks through all of it, `server/buyers/*.database.test.ts` and `server/search/marks.database.test.ts`
hold the rules.

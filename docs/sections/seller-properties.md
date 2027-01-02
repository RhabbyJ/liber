# Section: Homes, photos and ownership papers

A seller adds a home by its address, says what it is like, shows it, and proves that it is theirs to sell. Then it can invite
buyers (`invites.md`). How many homes fit in a plan is in `plans.md`. It is never a public listing: only its owner, the team and the buyers it was shown to ever see it.

## Where things are

- `app/seller/properties`: the list, `new`, a home's page (`[propertyId]/edit`) and the same home as a buyer sees it
  (`[propertyId]`). `components/homes` has one file for each part of these pages. `part.tsx` saves one part by itself,
  `unsaved.tsx` asks before anything typed is lost.
- `server/homes`: `status.ts` says where a home stands, `add.ts`, `change.ts`, `photos.ts` and `ownership.ts` change it,
  `place.ts` checks an address and finds its place on the map, `address.ts` asks the paid lookup and `records.ts` public records.
- `lib/property-address-text.ts` reads an address the way people type it, in the browser and again on the server.
- `server/uploads`: files on their way in. `components/upload/document-upload.tsx` is the box for one paper, for a buyer's badges
  as well.
- `lib/property-steps.ts`: the words for where a home stands, and the one next step. The list, the page and the invite page use it.

## Rules

- `homeStatuses` alone decides where a home stands. "Ready" is a column the database keeps by itself (`SellerProperty.ready`), which
  also admits the invites. Price and photos are asked for, but hold nothing up. Once somebody is invited the price can be changed,
  not removed. A price far away from the one before is asked about once.
- `nextStep` (`lib/property-steps.ts`) names one thing to do: a contract or a sale, then a letter, then a buyer who has asked for a tour or written last
  (`asks` in `server/homes/talks.ts`), then more buyers. `sellerTurnCount` counts the same ones for the menu.
- The button to the next part saves what is typed in another one. While a home is not verified, its invites and chats are on hold,
  and its card and its page say so.
- A seller sees from the first day how many buyers want each home (`countMatches`), on the list, on its page and on the map with
  that home chosen, and always the same number. It says that they fit only once price and size are known (`foundText`). Until the account is approved it goes by the rounded budgets that previews show, and
  the buyers themselves stay previews. An account on hold sees nothing of it.
- From its approval on a saved search tells the owner about new buyers, and the page says so (`watchHome` in
  `server/search/saved-searches.ts`).
- Under its talks a home says how many buyers were invited, have opened the invite and have replied, from the second one on. A no is not told
  apart from no answer, or a block would show.
- Beside the asking price an approved seller sees how many buyers fit at every price (`fitsByPrice`): the same number as
  `countMatches` gives once that price is saved, held together by a test. It says what budgets allow, never what a home is worth.
- Each part saves by itself, and only what was changed in it: `was` brings along what the boxes were filled with, so a page that is
  hours old does not undo what another device has saved since. A description that was changed elsewhere is refused instead: two texts
  cannot be put together.
- `components/homes/ownership.tsx` offers one way at a time: the ID when Stripe is on (`verifyOwnHome`), a paper when that did not settle it.
  What makes a home verified is in `verification-documents-badges.md`. "In review" says why the home is there again when a paper was
  refused, and counts from then.
- A review needs the address, a tax bill or deed with this address, the seller's word, and a photo ID unless Stripe has checked one.
  The reviewer refuses one paper or both; the other one still counts. Until it is sent a paper can be taken back, then only replaced. Nothing is added after
  an approval.
- Only one account can have an address verified. A home that comes back from the archive after another account has got there has to
  be verified again, and nobody hears why.
- Another address is another home. The database raises `identityVersion`, and the proof, open invites and chats end with the old one.
  Photos, and a bill nobody has decided on, go along when the address was only mistyped. The seller is asked that once a buyer was
  invited; before, it is taken for granted. The photo ID always goes along: it is about the person. A paper that stays behind waits
  for nobody any more. The same address in other words changes nothing.
- Whatever ends is said first, with numbers, and a tour or a letter of intent by the buyer's name. The answer goes back as
  `agreed`, so nobody agrees to less than what then happens.
- A home both have agreed on terms for says so in place of its status (`agreedText()` in `lib/property-steps.ts`), and can still be
  offered to others. When the seller says in the letter that the sale closed, it goes to the archive as "Sold"
  (`docs/sections/loi-negotiation.md`).
- Archiving ends open invites and chats too. The home can come back, they cannot. A home nobody was ever invited to, and nobody has
  checked, can be deleted for good from the archive. When a chat begins while the question is open, it is asked again.
- One address is one home for each seller; adding it again opens the one that is there. The plan says how many there can be, fifty at
  the most, archived ones not counted. Bringing one back needs room again. `listFull` says why there is none, before the press as well. A home that is there never goes because a plan ended.
- Only Los Angeles County, decided by the ZIP code, which also suggests the town letters go to. A home has a position only when the
  lookup knows exactly this address. Otherwise it counts for its ZIP code: a guess would show the wrong buyers. `locatedAt` says
  that the lookup has answered; while it is empty, `positions.ts` asks again once a day.
- Address lookups and public records cost money. An address that is saved is looked up at most 30 times a day for one seller. Both have limits for each person and for everybody together in a day,
  public records also for 30 days, because Melissa gives 1,000 free credits a month. Guests together can use up a third of a day's address
  lookups at the most, so they never take them from sellers. Records of another address than the one asked for are thrown away. The owner they name is kept for the admin, and
  typing the address by hand always works. What public records said is marked until the seller saves the details.
- `changedAt` is when something buyers can see was changed last. A save that changes nothing does not count.
- A seller without a verified home, or who was refused, can do all of this, except find and invite buyers. One on hold sees every
  home the way a buyer does, with the reason above.

## How a file gets in

1. The browser chooses an id and asks `POST /api/uploads` for an address, good for one file.
2. It sends the file there. People have no rights of their own in storage.
3. `POST /api/uploads/<id>/finish` opens the file on the server and makes what is kept of it: photos in up to three sizes, papers as
   pictures (`verification-documents-badges.md`). Only then it counts.

Asking twice, a double click and a lost answer all end with one file. A photo's id comes from what is in it, so whoever chooses the
same photos again for a home only sends the ones that are missing. Each file names the version of the address it was chosen for,
and is refused when the home is another one by then. A photo is kept in up to three sizes made from it; the original, with the place
it was taken, is gone before the photo counts. `server/uploads/session.ts` lists the states, and two jobs remove what nobody finished,
what was replaced and what was deleted.

`lib/property-photo-queue.ts` sends three photos at a time. After a lost connection, an outage or a new login in another tab they go
on by themselves; after a limit somebody presses "Go on".

## Easy to get wrong

- Lock the seller's list where an address comes to it (`lockList`), then the home (`lockHome`), the invite, the conversation, and
  call `endDeals` before the home itself changes.
- Compare a photo's `propertyIdentityVersion` with the home's. Photos of a former address stay in the table, and a deleted one gets
  1,000,000 added for an hour, so that Undo can bring it back.
- An action can arrive twice when its answer got lost. What is done already is then no error.
- Reading the page again after a session has ended leads to the login, and what was typed is gone. `LiveWhenSaved` waits until
  nothing is unsaved.
- The sentence beside the tick and `STATEMENT` in `ownership.ts` belong together: it records what the seller agreed to. The line
  below it, that a false claim may be illegal, has to stay.
- Whatever runs by itself takes the day's lookups first and gives them back at the end, as the walk does. `positions.ts` asks only in
  production.

`npm run journey -- homes` walks through it; `server/homes/*.database.test.ts` and `server/uploads/uploads.database.test.ts` hold
the rules.

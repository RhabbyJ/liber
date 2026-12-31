# Section: The buyer's profile and verification

The profile is what sellers search: where, what and for how much somebody wants to buy. `/buyer/profile` asks for it one
question at a time until it is published, and is the place to look after it from then on. On `/buyer/badges` a buyer shows
LiberDoor's reviewers what a seller cannot check.

## Where things are

- `packages/validators/src/buyer-rules.ts`, `buyer.ts`: what a field may hold, the same for the browser and the server.
- `lib/buyer-profile.ts`: the parts and the questions, what is missing, where somebody goes on, what sellers will see.
- `server/buyer`: `profile.ts` and `verification.ts` read, `change.ts`, `documents.ts` and `test-badge.ts` change, `actions.ts`
  is what the browser calls, `jobs.ts` writes to buyers who stay away. Uploading belongs to `server/uploads`, deciding to
  `server/admin`.
- `components/profile`: `first-profile.tsx` the questions, `my-profile.tsx` the page afterwards, `edit-part.tsx` its dialogs, and
  `fields.tsx` the fields of both. `components/verification`: one row for each badge.
- `components/upload/document-upload.tsx`: the box for every private document, also for letters and proofs of a home. A PDF goes
  at once, photos are pages that become one PDF in the browser (`lib/photo-pages.ts`, `lib/photo-pdf.ts`).
- What sellers see is `<BuyerView>` and `<BuyerCard>` with the buyer's own answers. It is never drawn a second time.

## Rules of the profile

- Publishing takes one place, one home type and the highest price, and checks the whole profile. Those three are asked first and are
  the only ones that are counted. From the budget on "Publish" is the green button in the same place on every question, and the one
  beside it leads to the next, which is optional. Whoever still needs an ID check goes straight on to it. A draft may have gaps, and it keeps what does not go with the chosen homes, such as
  the garage of somebody who tries out "Land". Once a profile was online, no part can be saved with a gap.
- Whoever signs up from a search begins with it: `answersFrom()` turns it into the first answers, and the page says so.
- A budget that misses a zero, such as $95,000 for a house, counts, and the box asks whether $950,000 was meant.
- A price that was just typed wins over one from before: a new highest price below the old lowest one takes that away, and never
  becomes a range nobody typed. Only two prices typed together in the wrong order change places (`settlePrices()`).
- Each part (`areas`, `home`, `features`, `money`, `about`) is saved by itself on the locked row. The page sends the part as it
  had it before along, and `combine()` changes only what is different: two windows never undo each other's answers. Words that were
  changed in both are never written over: the second window keeps them on its screen and says so.
- A pause hides the profile from search and from new invites. It ends nothing.
- `lastRefreshedAt` moves with every save and with publishing. `criteriaChangedAt` moves when an answer changes that a search can
  find, and when the profile comes back: alerts go by it. `publishedAt` makes a buyer new for sellers, so a pause (`pausedAt`) of
  less than a week leaves it alone.
- Whoever was not on LiberDoor for 30 days gets one mail, whatever their switches say, which names the day of the pause. After that day
  the profile is paused, but only if the mail went out: the row in `EmailOutbox` says so and is kept long enough for that. One that
  did not go out is sent again a week later, with another day. Whoever began a profile and stopped hears of it once, a day after the
  last answer.
- While the team hides a profile, the page says so with the reason. Only a real change moves `lastRefreshedAt` then, because that
  puts the profile in front of the team again.
- A place LiberDoor no longer covers stays on the list, and the page names it until it is gone from there. One open place is enough to
  stay online and to come back from a pause. Without one the database makes the profile a draft, and it is published again after
  another was chosen.
- The buyer's own words are about the home and the plans, never about family, age, origin, religion or health: the hint says so,
  and says it more clearly while such a word stands in the text (`isAboutPeople`). Email addresses, phone numbers and links are
  refused.

## Rules of the badges

- Where ID checks are on, the row for the photo ID leads to `/account/identity` instead of taking a file. That badge says nothing
  about money, so the profile page goes on to ask for a pre-approval or proof of funds.
- A badge has exactly one state and one next step, and `verification()` decides which. The order fits how the buyer pays.
- A new document takes the place of one that still waits. A badge counts until the document after it is approved.
- Withdrawing the document behind a badge ends the badge, and the question says so before. The action knows what the page showed,
  so nobody loses a badge that was approved a moment ago.
- A badge whose paper is not enough for the buyer's highest price says so, with the two ways on: another budget, or a paper for
  more. Whoever has just saved such a budget reads it there, once.
- Only the buyer and LiberDoor's reviewers can open a document. Sellers see the badge, never the document.
- In testing mode (`testingMode()`) buyers can give themselves a test pre-approval. It is marked as a test wherever it is shown,
  never makes the buyer's own pages say "verified", never replaces a real badge, and ends after a day.

## Easy to get wrong

- The questions save by themselves and never refresh the page: `refresh()` in an action that ends while `history.pushState`
  changes the address can load the whole site anew.
- The browser's Back brings a page as it came, not as it was left. `use-autosave.ts` remembers what became of the answers. It
  also keeps one that could not be saved, with a phone number in it for example: whoever comes back in the same tab finds it.
- Boxes that come with the page have `autoComplete="off"`. Otherwise a browser can fill in by itself what stood there on an old
  page, and it looks like the answers that are saved.
- An answer that never came leaves open what the server has. That part is sent once more without the state before it, and
  "Publish" waits for it. A page that belongs to somebody else by now, or to a LiberDoor that was replaced, tries nothing again.
- A document that waits for the connection or for the login is still on its way: the page asks before it is left, and does not
  read itself again, which after an ended session would lead to the login and lose the file.
- A photo that did not become a page is named until the rest is sent or more photos are chosen. A letter that lacks a page would be
  sent back.
- People go elsewhere while something is being sent. `isHere()` of `useSending` tells, and then the answer is said in a toast.
  That is why "Publish" answers with the `next` page and not with a redirect.
- The question somebody stopped at is not stored. `openStep` finds it in the answers, so a skipped question is asked again on
  another device.
- Only the dollars of the down payment are stored. While somebody changes the price, the percent stays.
- Sizes, lots and years are chosen from lists. An amount that is not on the list is added to it (`withOwn`) and never rounded.
- Land has no rooms and no features. One that stayed behind would keep every piece of land out, so saving removes it.
- Sellers see the day a buyer was last active, never the hour, and not when the profile was changed. No text may promise the second.

`npm run journey -- profile` walks through all of it, `server/buyer/*.database.test.ts` hold the rules.

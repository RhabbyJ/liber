# Section: Letters of intent

Buyer and seller of an accepted invite agree on terms in writing: a first letter by the buyer, then version after version, each
with 48 hours to respond, until both want the same. `/negotiations/[id]` is one exchange, `/negotiations` all of somebody's.

## Where things are

- `packages/validators/src`: `loi-terms.ts` what a letter holds, its defaults and limits; `loi-money.ts` every rate and sum;
  `loi.ts` what a request may contain. The first two are free of zod, so the browser imports them by their full path.
- `components/loi/fields.ts`: the one table of all lines, with their names, words and hints. Page, editor, review, comparison and
  PDF read it, so a new term is one entry there, its type in `loi-terms.ts` and its editor in `edit-line.tsx`.
- `components/loi/proposal.ts`: who may write which line, what counts as a change, and what is missing. Browser and server use it.
- `server/loi`: `thread.ts` reads an exchange, `read.ts` what one person may see of it, `list.ts` the lists, `letters.ts` what the
  chat and the homes show of letters; `start.ts`, `draft.ts`, `send.ts`, `answer.ts`, `outcome.ts`, `jobs.ts` change it;
  `own-costs.ts` and `seller.ts` keep what stands beside a letter; `others.ts` who else is still waiting; `pdf.ts` prints it.
- `components/loi`: `letter-page.tsx` the page, `desk.tsx` switches it to `editor.tsx`, `first-letter.tsx` the questions of a
  first one (`first-steps.ts`, which also keeps in this browser at which question somebody left), `aligned.tsx` what stands
  there once both have agreed (`next-lines.ts`: what usually comes next), `draft-keeper.ts` saves what is written, `typed.ts`
  understands what people type. `/negotiations?home=<id>` compares what came in for one home.

## Rules

- A letter needs an open deal without a hold, and `featureOn("LOI", buyer, seller)`. Everybody else gets "not found", the seller too
  while a first letter is only being written.
- Versions never change. Buyer and seller take turns; the author can replace a version nobody has answered yet, and the 48 hours
  start again. What is sent is the saved draft the person saw, never what the request says. Whoever writes on after the press takes
  it back.
- A first letter starts with what LiberDoor knows: name and email of the account, the money of the profile, and whether the map puts the
  home inside the City of Los Angeles. All of it can be changed, and nobody but the buyer sees it before it is submitted.
- When the 48 hours would run out before a tour of the two is over, the dialog says so before anything is submitted (`BesideTour`), and
  the letter can wait as a draft. It stops nobody.
- On a page the first mention is "letter of intent (LOI)", after that "LOI". Lines whose name does not explain itself open a short
  explanation (`about` in `fields.ts`). The seller also reads how far the price is from the asking price.
- After no, withdrawal or lost time the buyer can write again, filled with the last terms; the seller only after lost time. That is
  a new row (`attempt`), but one exchange with one count for people.
- On hold the time runs on, because the end is written in the letter. Nobody can submit or agree, both can decline or take back,
  and every place that shows the letter says when it runs out.
- Each side writes only its own lines. Funding, names and contacts are the buyer's; whether somebody died in the home is the
  seller's. The deposit is always 3 %. When a seller's counter changes the price, the down payment keeps its share and is no
  change of its own; a sum a buyer has typed stays.
- **Own costs** (`own-costs.ts`: the seller's agent, other closing costs) belong to one person and one home, count in all their
  letters for it, and never leave the server for the other person: not as a line, a change, a total or in the PDF. The PDF of the
  letter is the same for both, to pass on; one's own sums are a file of their own (`?part=costs`). The seller's
  loan payoff is not even sent to us.
- A letter with a loan needs the lender's contact and, when the buyer submits it or agrees to it, a valid pre-approval badge or a
  document that waits for review (`evidence.ts`). With cash a proof of funds is offered, never asked for. Whatever the price, the
  pre-approval lets the buyer send it; the seller reads the badge beside the letter only when it covers that price.
- Once both have agreed, the seller can add who sells, for whoever prepares the agreement (`seller.ts`). The buyer sees it and it
  stands in the PDF, but it is no part of the terms and no version.
- **What became of it** (`outcome.ts`): contract, escrow and closing happen elsewhere, so one of the two says "We have a contract",
  "The sale closed" or "It fell through", the other one is told and can take it back, one step at a time. Only who said that it fell through can take that back. We check none of it, and
  no mail or page says that we did. `stateOf()` makes `contract`, `sold` and `fell` of it; the stored status stays `TERMS_ALIGNED`.
- Whoever says something changes only what is theirs. When the seller says that the sale closed, the home goes to the archive as
  sold and everything open about it ends. When the buyer says it, the seller is asked to confirm. The one who bought it keeps the
  page of the home (`boughtIt` in `server/deals/deals.ts`); everybody else reads that it is no longer available, never of a sale.
- After it fell through the chat goes on, and the buyer can begin again. When nobody says anything, both are asked a week after they
  agreed, a week after the planned closing, and once more a month later each (`jobs.ts`).
- Money is in cents, and a stored result is shown as it was calculated then. `LOI_CALCULATION_VERSION` tells them apart; versions
  1, 3, 5 and 7 are in production, and `loi-old-letters.fixture.ts` holds one of each. What we work out is an estimate and is read
  in whole dollars that add up (`sums.ts`); cents only stand in sums somebody typed.
- It is not an offer, a contract or a signature, and every page, the review and the PDF say so. No "sign", no "accept the offer".
- "Use terms from an earlier letter" takes only versions this person sent, and leaves out words the other person wrote.
- Locks: home, invite, conversation, letters. The line in the chat and the notice are written in the same transaction.

## Each July

The City of Los Angeles sets new limits for Measure ULA. The rates in the code are for July 2026 to June 2027.

1. Look them up at finance.lacity.gov (Measure ULA) and lavote.gov (documentary transfer tax).
2. Change `LOI_RATES` in `loi-money.ts` and raise `LOI_CALCULATION_VERSION`. The words on the page are built from the rates.
3. `npm test -w packages/validators -- loi`. The worked cases with the old limits need new numbers, worked out by hand.

## Easy to get wrong

- Time is up at the deadline, not when the job has run: ask `stateOf()`, never the stored status.
- A draft belongs to a version. When a newer one arrives, `carriedOver()` puts the person's changes on top of it, and they are told.
- `address.ts` opens and closes the editor in the browser, without the server. `desk.tsx` sets scroll and focus itself then, and
  `letter-live.tsx` after everything somebody does without the editor.
- A save says which draft it follows, by a number from one counter in the database (`nextNumber()` in `draft.ts`): no number ever
  stands for two texts. Whatever changes the draft on the server takes a new one and tells the browser, or the next save looks
  like another device. Then the person is asked which one counts, and until they have answered nothing is saved or submitted.
- Letters of the first schema hold in their terms, for ever, what both sides had noted for themselves. Read stored terms only with
  `readTerms()`, which leaves that out.
- A seller who goes on after lost time answers a copy of the buyer's last version, because the first row is always the buyer's.
- A notice leads to the first letter of its exchange (`exchangeId`), whichever row it is about, so that an open page knows its own news.
- The home of a deal always comes from `homeFor(role, …)` in `server/invites/home.ts`. Once the seller took it back, a buyer sees what
  the letter was written about, not today's price, words or photos.
- `typed-field.tsx` reads its text after every key, also half a price. What nobody can read changes nothing, and the line does not
  close over it. Try a field with real keys: pasting hides such mistakes.
- A sum that leaves something out names it. "Not sure" about the City of Los Angeles is not "No", and other cities have a transfer tax
  of their own, whose rates we don't know. A condo without a stated fee has an HOA that is not known, not none.
- On paper there is only the letter: `.screen` in `letter.module.css` is for what stays on the page, `.paper` for what is only printed.
- The PDF embeds its own font (`server/loi/fonts`, shipped by `outputFileTracingIncludes` in `next.config.mjs`).

## Before it opens to people outside the test

Counsel approves the fields, the wording, what the deadline means and how long letters are kept. One mail of each kind has arrived
in a real mailbox. Two people went through it by hand, on a phone and with the keyboard only.

`npm run journey -- letters` walks through it with two people at once; `server/loi/*.database.test.ts` hold the rules, the tests in
`packages/validators` the sums.

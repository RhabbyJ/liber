# Section: Documents, verified homes and badges

What people send to prove something, who may open it, and what an admin's yes gives them. Sending is in `server/uploads`, the
buyer's side in `buyer-profile.md`, the seller's in `seller-properties.md`, the desk around it in `admin-ops.md`.

## Where things are

- `packages/validators/src/admin-rules.ts`: `BUYER_DOCUMENTS` says which document proves which badge and for how long,
  `HOME_DOCUMENTS` what a home needs. No other place decides that.
- `server/verification/homes.ts`, `badges.ts`: the decisions. `home-case.ts`, `document-case.ts`: what an admin sees before one.
  `review-time.ts`: how long the last ones took, as a sentence for whoever has just sent something.
- `server/verification/by-records.ts`: the decision about a home that nobody has to make.
- `server/verification/jobs.ts`: ends badges, reminds buyers, tidies what nobody could decide, and clears up after testing mode.
- `app/api/documents/[documentId]/route.ts`: the only way to open one. `components/admin/paper-view.tsx` shows it in the page.
- `server/uploads/render.ts`: makes the pictures that are kept of a paper. `render-stored.ts` does it for older ones.
- `server/identity`: paid ID checks. `check.ts` holds the rules, `checked.ts` answers whose ID is checked, `price.ts` what one costs.
  `app/account/identity` is the page. `server/payments/stripe.ts` is all that talks to Stripe, `app/api/stripe/webhook` hears from it.
- `server/verification/test-homes.ts`: homes that testing mode opens without a check.

## Opening a document

- Only its owner and admins can. Everybody else gets the 404 of an unknown one, and so does an admin once the owner took it back.
- The bytes come through the route. No link into the storage ever reaches a browser.
- Each time an admin opens one, that is written down and shows in the history under "Documents opened". So the documents of a
  decided case stay shut until somebody asks for them.
- A document is shown inside the page only when the file itself is a PDF or a picture, never because of its name.

## What is kept of a paper

- Never the file somebody sent. `renderDocument()` draws every page and keeps a PDF of these pictures, or one picture. Scripts, links,
  attached files and the place a photo was taken are gone, so nothing of a stranger's file ever runs on an admin's computer. That
  takes the place of a malware scanner. The original is deleted before the paper counts.
- A file that cannot be drawn is refused with the reason: a password, more than 25 pages, broken, or not a PDF or photo at all.
- `isRendered` says that a file was made this way. One from before is drawn the first time somebody opens it, and the original goes then.
- Its pictures are deleted 30 days after it stopped counting: the badge has ended, a newer one took its place, it was refused or the
  home is gone (`old-papers.ts`). So is one that nobody was asked to look at for that long, and the photo ID beside a refused bill. What was decided stays, and the page of the case says that the paper was deleted.
- Each place to send one asks to black out account and Social Security numbers: nobody here needs them.
- PDFium runs as WebAssembly inside of the request, one instance for each file, with limits for pages, pixels and time.

## Homes

- **By itself** (`verifyByRecords`), when all of this is true: the seller gave their word for this address, Stripe has checked their
  ID, the county's owner is the name on it, and the address on it is this home. Both are needed: names repeat, and a tenant
  lives there too. It is asked when the seller presses "Verify with my ID", when they send papers, and when their check passes.
- Records count only for this very address. Melissa answers with the nearest one it knows when it doesn't know the one asked for
  (`records-answer.ts`).
- It does nothing when an admin has said anything about this home at this address before or no to any home of this seller, when another account claims the address
  or has it, when the seller was refused or is on hold, and with Stripe's real test keys, where anybody passes (`isProof`). The home
  then goes the way of the papers.
- The address on the ID is asked of Stripe each time and never kept or logged.
- **By an admin**, once for all its papers: the paper has to show this address and the name on the checked ID. Without Stripe's keys
  a photo ID is a paper of its own.
- The first verified home gives its seller access, whichever way it was verified. Only sellers an admin has decided about before
  wait for one (`asksForAccess`).
- A decision counts for the address as it was (`identityVersion`). After a change of the address the home is decided again, with
  another bill. The photo ID goes along, as a copy when somebody has looked at it already (`keepPhotoId`).
- A reason about one paper leaves the other one standing, so only one has to be sent again (`wrongPaper`). That also holds when an
  approval is taken back or the reason is changed. The reasons on offer are about papers that were sent: with a checked ID there is one.
- The seller gives their word for an address once (`isTheirs`). It stays ticked when a paper is needed after all.
- An address is verified once, on whichever account; the database has a unique key for it. While two wait, each case names the
  other.
- The case shows the owner that public records name for this address, and the name on the seller's ID check. There both only help:
  records are often old, and homes belong to trusts. `recordOwnerVersion` says for which address the owner was found.
- When an approval is taken back, the home's invites and chats go on hold until it is verified again.

## ID checks

- `IdentityCheck` has one open row for each account. It goes from unpaid to paid, to Stripe's check, and to verified.
- What a message from Stripe or an address says is never believed: it only tells us to ask Stripe (`currentCheck`,
  `heardFromStripe`). The page asks as well, so nobody waits for a message that got lost.
- Paid once is paid: an open payment page is used again, and a failed check goes on without another payment. So does one whose ID has
  another name: they take that name over, or show another ID (`anotherId`).
- **By hand** (`checkByHand`): an admin looks at ID and face together, for somebody who doesn't want to take a selfie for Stripe. It is free, takes
  the place of a check that was begun, and what Stripe had of that is deleted. Nobody does it for themselves, no picture of the ID is kept,
  and the badge says "LiberDoor" as its source. Where a face is measured, the law in some states wants another way to be there.
- Another account with the same name, its own or the one on its ID, is shown to the admin beside the case (`same-name.ts`). When an admin has
  shut that one out, nothing is verified by itself: it may be the same person again, or only the same name.
- A check gives its badge once (`badgeGivenAt`). When an admin ends that badge, publishing again does not bring it back.
- A full refund or a dispute ends a check, also a passed one, and the badge it gave, and the person hears of it. A part of the money changes nothing.
  Homes verified with it stay verified: an admin who wants that otherwise takes the approval back.
- Whatever changes a name holds the account's row first, as the check does. Otherwise somebody could be verified and carry another name.
- `requireIdentity()` stands in front of the first publishing and of every invite, on the server. Without Stripe's keys it lets everybody by.
  `checkAhead()` says the same to the pages before, with the price or that it is paid, so that nobody meets it at the last button.
- Every paid plan includes the check (`includesCheck`), so nobody pays for it twice. A check made with a test key counts only while the site
  has one: `isLive`.
- What Stripe keeps for us goes when the check has run out, was refunded or never finished (`forget.ts`, `personal-data.md`).
- After a change of the name `compareAgain()` looks whether the checked ID still fits.
- `verifyHomesOf()` goes through the seller's homes as soon as the ID is checked. A home that it does not settle needs one paper, and
  the seller hears so (`HOME_NEEDS_PAPER`).
- `ID_CHECKS=1 npm run dev` has them on this computer, with `scripts/local/stripe.mjs` in place of Stripe, and `ID_CHECKS=1 npm run journey`
  walks through them.

## Badges

- Approving a document gives its badge in the same moment, and rejecting it later ends the badge: there is no badge without its
  document or its ID check.
- A badge counts until the day its document says, which the admin copies from a pre-approval or a photo ID. Without one, and at
  most, a pre-approval and proof of funds count 90 days and a photo ID a year, from the first approval.
- A badge about money counts for homes up to the price its document is enough for (`coversBudget`), which the reviewer reads and types,
  for a pre-approval and a proof of funds alike (`isAboutMoney`): a lender's letter may name a loan, a statement a down payment. The field
  starts empty. The buyer's own highest price stands beside it, so that it is not approved by a press. On a profile that is compared with the buyer's highest price,
  beside a letter with the price of the letter. Above it the badge is simply not there, on cards, pages, in filters and their
  numbers. `activeBadges()` asks for the price, so nobody forgets it. No seller ever learns the amount, or that a badge is
  missing. A badge without an amount counts at every price.
- "It was approved by mistake" is our mistake: the home or the document waits for a decision again as it is, and nobody sends
  anything again (`isOurMistake`).
- Only the newest document of a kind can wait or be approved. The badge of an older one counts until then, and is not ended "by
  mistake": nobody would look at that document again (`canGoBack`).
- A badge stops counting the minute it expires. The clock writes that down, and has reminded the buyer 14 and 3 days before.
- A badge says what an admin has seen on paper, or Stripe on an ID. No text may promise financing, an invite or a sale because of it.

## Testing mode

- `testingMode()` is for the time in which only the team uses LiberDoor. Then an admin can open a home for invites with "Test
  approval", which says everywhere that ownership was not checked and never becomes a verification.
- Once it is off, everything it gave away ends by itself within a minute (`clearTestApprovals()`, a job): test homes, test badges,
  and sellers nobody has approved. What rests on them goes on hold and stays readable. Admins are different: `admin-ops.md`.

## Easy to get wrong

- `@hyzyla/pdfium` has a `.wasm` beside its code, so it stays in `serverExternalPackages`. Without that file no paper gets in on Vercel:
  look at one upload on the build after changing anything about it.
- End a badge before its document falls: otherwise the database ends it without a reason and nobody is told (`endNow`).
- The day until which a badge counts is a day in Los Angeles; the database keeps UTC.

`npm run journey -- admin` decides one of each kind, `server/verification/*.database.test.ts` hold the rules.

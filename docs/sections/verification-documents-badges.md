# Section: Documents, verified homes and badges

What people send to prove something, who may open it, and what an admin's yes gives them. Sending is in `server/uploads`, the
buyer's side in `buyer-profile.md`, the seller's in `seller-properties.md`, the desk around it in `admin-ops.md`.

## Where things are

- `packages/validators/src/admin-rules.ts`: `BUYER_DOCUMENTS` says which document proves which badge and for how long,
  `HOME_DOCUMENTS` what a home needs. No other place decides that.
- `server/verification/homes.ts`, `badges.ts`: the decisions. `home-case.ts`, `document-case.ts`: what an admin sees before one.
  `review-time.ts`: how long the last ones took, as a sentence for whoever has just sent something.
- `server/verification/jobs.ts`: ends badges, reminds buyers, tidies what nobody could decide, and clears up after testing mode.
- `server/verification/document-access.ts`: whether private documents can be sent, opened and decided at all right now.
- `app/api/documents/[documentId]/route.ts`: the only way to open one. `components/admin/paper-view.tsx` shows it in the page.
- `server/verification/test-homes.ts`: homes that testing mode opens without a check.

## Opening a document

- Only its owner and admins can. Everybody else gets the 404 of an unknown one, and so does an admin once the owner took it back.
- The bytes come through the route. No link into the storage ever reaches a browser.
- Each time an admin opens one, that is written down and shows in the history under "Documents opened". So the documents of a
  decided case stay shut until somebody asks for them.
- A document is shown inside the page only when the file itself is a PDF or a picture, never because of its name.

## Homes

- A home is decided once for both papers, the photo ID and the bill or tax statement: the seller has to be who they say, and the
  paper has to show this address and the same name.
- A decision counts for the address as it was (`identityVersion`). After a change of the address the home is decided again, with
  another bill. The photo ID goes along, as a copy when somebody has looked at it already (`keepPhotoId`).
- A reason about one paper leaves the other one standing, so only one has to be sent again (`wrongPaper`). That also holds when an
  approval is taken back or the reason is changed.
- An address is verified once, on whichever account; the database has a unique key for it. While two wait, each case names the
  other.
- When an approval is taken back, the home's invites and chats go on hold until it is verified again.

## Badges

- Approving a document gives its badge in the same moment, and rejecting it later ends the badge: there is no badge without its
  document.
- A badge counts until the day its document says, which the admin copies from a pre-approval or a photo ID. Without one, and at
  most, a pre-approval and proof of funds count 90 days and a photo ID a year, from the first approval.
- A badge about money counts for homes up to the price its document is enough for (`coversBudget`), which the reviewer reads:
  a lender's letter may name a loan, a statement a down payment. On a profile that is compared with the buyer's highest price,
  beside a letter with the price of the letter. Above it the badge is simply not there, on cards, pages, in filters and their
  numbers. `activeBadges()` asks for the price, so nobody forgets it. No seller ever learns the amount, or that a badge is
  missing. A badge without an amount counts at every price.
- "It was approved by mistake" is our mistake: the home or the document waits for a decision again as it is, and nobody sends
  anything again (`isOurMistake`).
- Only the newest document of a kind can wait or be approved. The badge of an older one counts until then, and is not ended "by
  mistake": nobody would look at that document again (`canGoBack`).
- A badge stops counting the minute it expires. The clock writes that down, and has reminded the buyer 14 and 3 days before.
- A badge says what an admin has seen on paper. No text may promise financing, an invite or a sale because of it.

## Testing mode

- `testingMode()` is for the time in which only the team uses Liber. Then an admin can open a home for invites with "Test
  approval", which says everywhere that ownership was not checked and never becomes a verification.
- Once it is off, everything it gave away ends by itself within a minute (`clearTestApprovals()`, a job): test homes, test badges,
  and sellers nobody has approved. What rests on them goes on hold and stays readable. Admins are different: `admin-ops.md`.

## Easy to get wrong

- Files are not scanned for malware yet. That is why documents are closed on a public site: then nobody can send, open or approve
  one, and the pages say so. Taking a badge or an approval back still works. `docs/product/production-decisions.md` has the plan.
- End a badge before its document falls: otherwise the database ends it without a reason and nobody is told (`endNow`).
- The day until which a badge counts is a day in Los Angeles; the database keeps UTC.

`npm run journey -- admin` decides one of each kind, `server/verification/*.database.test.ts` hold the rules.

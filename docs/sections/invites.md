# Section: Invites

An approved seller opens one private home to one buyer, with a few words. The buyer has 48 hours, and a reply or a tour request
accepts the invite and opens the chat. Buyers have `/buyer/invites` with a page for each invite and `/buyer/invites/compare`, sellers
`/seller/invites` and the form at `/seller/invite/[buyerProfileId]?home=`, which also opens over the map, Saved and the buyer's page
(`app/@overlay`).

## Where things are

- `packages/validators/src`: `invite-text.ts` holds every prepared sentence with its version (openings, quick replies, the
  reminder), `invite.ts` what a request may contain.
- `server/invites`, writing: `compose.ts` reads what the form starts with and `send.ts` sends. `answer.ts` declines, withdraws and
  marks as seen, `remind.ts` asks once more, `interest.ts` is for a buyer who changes their mind, `limits.ts` counts, `jobs.ts` is
  for the clock. The browser calls `actions.ts`.
- `server/invites`, reading: `lists.ts` both lists, `sent.ts` what only the seller's needs, `compare.ts` homes side by side,
  `received.ts` one invite. `home.ts` decides how much of the home its buyer sees. `note.ts` keeps what the buyer wrote down for
  themselves.
- `lib/invite-list.ts` is the address of a list, `lib/invite-next.ts` what can follow after the end, also for the chat and the
  buyer's page.
- `components/invites`: `received-invite.tsx` is the buyer's page and `answering.tsx` holds the reply and the tour request.
  `invite-form.tsx` is the form, `compare-homes.tsx` the comparison, drawn with the table of Saved.
- `components/home`: the parts of a home that both see: its photos, where it is, how it fits.
- `<InvitedHome>` and `<ReceivedCard>` are what the buyer sees. The seller's preview is made of the same two, never drawn again.

## Rules

- Where ID checks are on, a seller needs one before sending (`requireIdentity`), and comes back to the same invite afterwards. The form
  says so from the start, with the price, and has "Verify my ID" where "Send invite" would be (`idCheck`). Buyers read "ID verified"
  on the invite of whoever has one.
- An invite is sent by hand: one seller, one buyer, one home, nothing automatic. `MANUAL_ONLY` stands once where it is sent and once
  where it is answered.
- At most 25 in any 24 hours, counted from the invites under a lock for each seller, so withdrawn and declined ones count too. In
  30 days as many as the plan has (`plans.md`), where one that ran out without an answer does not count. The form names what is left in
  the plan, or in the day once that stops them, and when the next one is possible: also when the first waiting invite runs out. One open invite for each seller, buyer and home. Other numbers are the owner's decision.
- The database has the last word (`invite_refusal()` and the trigger `invite_admission`). `send.ts` turns its codes into words.
- Nobody learns that they were blocked. For the seller it is the same answer as for a buyer who left or never existed.
- When the time is up an invite counts as ended everywhere, also before the job has run. The job tells both, and reminds the buyer
  24 and 4 hours before the end, once each; one that was missed, because nobody could answer or no job ran, goes out later. While an invite is on hold the time stands still on its last day.
- The seller has one reminder, a day after sending. It is a message of the chat.
- Declining is a real no and asks first. A review that puts an invite on hold does not take the no away. After a no the form begins
  with another home.
- For 30 days after a no, or after the time ran out, the buyer can say once that they are still interested. The seller is told, with
  the way to invite again, and the invite stays over. It is offered only while the seller could send it again, and why it is not is
  never said: it may be a block. Only that the buyer's own profile is not online is said, because they can change that.
- After an end the buyer reads what goes on: other sellers can still find them, or that their profile is not online.
- Twice is the same as once, for sending within ten minutes: Next.js asks again by itself when an answer got lost.
- A list shows one of its parts, Waiting, In contact or Past. Without `?show=` it opens where something waits for this person.
- The words a seller wrote last about a home are one press away for the next buyer. They are never filled in by themselves, and not
  offered when they name the buyer they were for.
- Two to four homes can be compared, the ones in the address or else the most urgent, and only those the buyer can still have.
- The buyer sees the home as it is today. Once the seller took it back or archived it, or it became another home, or one of the two
  blocked the other, or the seller's account was closed, only the facts the invite came with are left: no photos, no description, no
  pin on the map, no new address. `homeShown` (`server/deals/deals.ts`) decides that, for the photos themselves as well
  (`app/api/property-images`). Whoever bought the home keeps seeing it, once its
  seller has said that the sale closed; the buyer's own word is not enough.
- A buyer can keep a note about each home, also after the end, and it stands beside the others when homes are compared. Nobody else
  ever gets it: no query for a seller, an admin, a report or a mail names `Invite."buyerNote"`. It is typed, saved and sent again
  the way a seller's note about a buyer is (`components/buyer/notes.ts`, `docs/sections/buyer-page.md`).
- A home without a price or photos can be offered. The form says that it would help, and never stands in the way.
- Buyers hear of a new price while their invite waits or their chat is open (`server/homes/jobs.ts`): a line in the chat, one in the
  bell, an email without the amount. Not at once but when the home has been left alone for ten minutes, so a slip of the finger never
  reaches anybody. The same email ("It went down.") goes out once a day, however often the price moves. The invite says how far it is from the price it came with.

## Easy to get wrong

- People close the form, go Back or press a link while something is being sent. `onSuccess` and `isHere()` are for those who are
  still there, everybody else reads it in a toast. What has to happen in any case, like forgetting the draft, belongs before that.
- The form never refreshes the page, because it can lie over another one (`lib/fresh-page.ts`). It reads its own part again with
  `readNewInvite`, and the pages underneath read themselves again when it has closed. The home chosen in it, sent or not, goes
  into the address of the buyer's page below, which goes on with that one.
- An invite can end while its buyer writes. The two dialogs belong to the page and not to the buttons that open them, so the words
  stay on the screen, and the page says why nobody can answer.
- Opening an invite marks it as seen, and that comes back as a live hint. `<LiveRefresh marksRead>` leaves it out: Back has to
  wait while a page refreshes.
- It is seen when it is on the screen, not when the server has made the page: a tab in the background does not count.
- The seller's words are read from the chat and not from the invite, because LiberDoor may have removed them there.
- Messaging can be switched off (`chatsOn`). Then an invite can still be opened and declined, but not answered, and the seller's
  reminder stays unsent.
- A draft lives in the tab and belongs to one seller and one buyer, because somebody else may log in in the same tab.
- A photo in large has an address, `?photo=3` (`components/home/photo-address.ts`), so that Back closes it and does not leave the
  home.
- Somebody with the other role gets the page that says for whom this one is, never "this invite is gone".

`npm run journey -- invites` walks through it with several people at once, `server/invites/*.database.test.ts` hold the rules.

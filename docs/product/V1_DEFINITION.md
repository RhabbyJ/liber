# What LiberDoor does

The scope, as the owner and the CEO decided it. `docs/PRODUCT.md` is the short version; this file wins over every other
document. What is not in here is not built without the owner's word and a change to this file.

## In short

LiberDoor is a private directory of people who want to buy a home in Los Angeles County. Sellers search it, invite one buyer at a
time to a home that is not listed anywhere, and the two continue in one chat, up to a letter of intent. LiberDoor never makes an
offer, holds money or decides anything for them.

1. A buyer signs up, describes the home they look for and publishes the profile. Before the first time they
   verify their ID. Papers reviewed by LiberDoor earn it more badges.
2. A seller signs up, adds a home and shows that it is theirs to sell. With the first verified home they can search and invite.
3. The seller searches, sees who fits and why, and sends an invite by hand.
4. The buyer sees the private home, replies, asks for a tour or declines.
5. Both agree on a tour, and if they like, on terms for a contract that is prepared elsewhere.

## People

One account can be a buyer, a seller or both, chosen at sign-up and checked by the server from the database at every step.
Whoever chose one side can add the other in the account, or on a page that is only for that side. It is as if they had chosen
both: a new seller still has to verify a home before they see whole profiles. A side cannot be taken away again. Nobody can make
themselves an admin.

- **Guest**: the map with up to four buyers, the filters, and how LiberDoor works.
- **Signed in, without access as a seller**: the same careful cards, but all of them.
- **Approved seller**: full search, buyers' pages, invites from homes that are ready. The first verified home gives this access.
- **Admin**: reviews homes, papers, reports and the sellers somebody has decided about before. Admins see what a decision needs
  and never browse chats.

**A name is never shown in full to other people.** They see the first name and the first letter of the last name, or a name of
one word as it is, with an avatar with initials, and a short code where it tells apart two people with the same name. The full
name, the e-mail address and the phone number belong to the account's owner and to reviews. LiberDoor has no photos of people.

A sign-up that nobody confirms for 30 days is removed. A browser stays logged in for 60 days after the last visit.

## The map (`/`)

One map for everybody, and the home page. There is no marketing page in front of it and no second map. `/how-it-works` explains
LiberDoor in a few steps, with what it checks and what it is not. It has no invented numbers, people or quotes.

- Guests may search and filter. They see at most four cards and the true total, then an invitation to sign up.
- Cards for people without access carry no way to the person: no page, no code, no contact, no note, nothing about paying or
  timing, and budgets only in steps of $50,000. The filters count with the same steps and ignore what the card does not say, so
  no row of questions finds out more. A guest's card opens "Create account", which leads back to this search. A seller without
  access reads what is missing to see this buyer's whole profile, with the way there. For whoever only buys it is no link.
- A buyer reads one line over the list: the reply that is due first or the next tour, whichever is sooner, otherwise what keeps
  sellers from finding them, or that these are buyers like them and homes come by invite.
- A pin stands in the middle of a place buyers want, never near a buyer. Its number counts different buyers. Searching never
  moves a pin. Only the chosen place is outlined. Where there is room, the name of the place stands beside the number, or of the
  part of the county for a number that stands for many places. A search with one of the seller's homes begins with the home and
  everybody who fits it.
- Before an approved seller has chosen anything, a line over the list says how many buyers fit the home they used last.
- Buyers are never listed for search engines, and no page about a buyer is public.

**Where.** Los Angeles County: its 88 cities, 304 ZIP code areas (the Census version, close to the postal one), 269
neighborhoods and communities, and 11 regions such as the San Fernando Valley, each the sum of its cities and neighborhoods. A
buyer can also be open to the whole county; in a search that is the same as no place. Two places match when they are mostly the
same ground. Typing finds places by any word of the name, common short names, the names people use for a part of a place
("Sawtelle" finds West Los Angeles and says so) and with small typos, but only a person choosing one selects it. A ZIP code says
what is in it. A street address leads to the buyers for its neighborhood or ZIP code, "Current location" to those for the
neighborhood or city somebody is in. Neither is kept. New places come as a reviewed data set.

**Only homes to buy**: house, condo, townhouse, manufactured home, land. No rentals and no commercial property.

## The buyer's profile

- Up to five places, the first being the main one. Home types, beds, baths, size, lot, year, condition, must-haves and
  nice-to-haves from fixed lists, the budget, how they pay, the down payment, how soon, and a few sentences of their own.
- The first time it is one question on a screen, saved while it is answered, with what sellers will see beside it. The three it
  takes to publish come first: places, the kind of home, the budget. From there on the buyer publishes at once or answers the
  rest first. Afterwards each part is changed by itself.
- One place, one home type and the highest price are required to publish. A published profile never loses them. A place LiberDoor no
  longer covers is named on the buyer's page. One open place is enough to stay online and to come back from a pause.
- Nothing about family, origin, religion, age or health: the form says so, and once more while such a word stands in the text.
  An e-mail address, a phone number, a link or an account name in the text is refused, and says why.
- One switch, "Sellers can find you", hides the buyer from search and from new invites. Chats go on. Back within a week they are
  not shown as new again.
- Sellers see when a buyer was last on LiberDoor. One who was not there for 30 days is asked by mail whether they still look, and
  told on which day they are paused. After that day they are, and one press brings them back. Nobody is paused without that
  mail: one that did not go out is sent again a week later. Whoever began a profile and did not publish it hears of it once, a
  day later.
- The buyer sees how many sellers opened the profile, never who.

## ID checks

The CEO's decision of December 2026: buyers and sellers both show who they are, and pay for it themselves.

- A buyer needs an ID check before the profile is published for the first time, a seller before sending an invite. Whoever was
  published before keeps going, and a photo ID that an admin approved for the badge counts as well. Everything else stays free.
- Nobody has to take a selfie: whoever writes to us instead shows the ID to an admin on a call, who marks it as verified. That is free.
- It costs $19 once, a price the owner sets (`LIBER_ID_CHECK_PRICE`). Stripe takes the payment, then compares a driver's license,
  state ID or passport with a selfie. A failed photo is tried again without paying again. After a full refund the check no longer
  counts and its badge ends. Homes verified with it stay verified until an admin takes that back.
- Every name of the account, at least a first and a last one, has to stand on the ID. If not, the account can take the
  name on the ID, unless papers were already sent under the other one. Then only we can change it. Whoever took the wrong ID
  shows another one without paying again.
- A passed check gives a buyer the identity badge, for a year. A seller can use it to verify a home, and the buyers they invite
  read "ID verified", also for a year. When the year is over only that goes: both can renew it, and nobody has to.
- Whoever has to do one reads so, with the price, before the work and not at the last button, and before paying which name of the
  account has to stand on the ID.
- Until both of Stripe's keys are there, nobody pays and nobody is asked for a check.

## Plans for sellers

The CEO's wish of December 2026. Buyers never pay for a plan.

| Plan | Homes | Invites in 30 days | Price |
| --- | --- | --- | --- |
| Free | 1 | 3 | $0, plus $19 for the ID check |
| Plus | 3 | 20 | $19 a month |
| Pro | 10 | 60 | $39 a month |

- A plan renews every month until the seller cancels it. Price, renewal and the way to cancel are said before paying, and the seller
  ticks that they agree. The first mail says it again, and one a year reminds them.
- Cancelling and changing take a click on `/pricing` and one on Stripe's page. A cancelled plan stays until the end of the month
  that was paid for. After a change the days that were paid for already count toward the new price.
- After a declined card the plan is kept for 14 days, and the seller is asked for another card. A full refund of this month ends it.
- The ID check is part of every paid plan.
- An invite that nobody answered in time does not count against the plan. The 25 a day hold for every plan.
- When a plan ends, homes, invites and chats all stay. Only another home or invite needs room in the plan again. Whoever has no
  room for one more home reads how many to archive, and which plan has room.
- A plan is never sold as anything else: no badge, no better place in a list, no more about a buyer.
- `/pricing` says all of this on one page. Without Stripe's keys there are no plans, no such page and no limits but the daily one.

## Badges

A badge says that an admin looked at a paper, or that Stripe checked an ID. What is paid for is the check, never the badge: nobody
gets one who does not pass.

| Badge | Rests on | Lasts |
| --- | --- | --- |
| Pre-approval reviewed | A lender's letter in the buyer's name | Until the day on the letter, at most 90 days |
| Funds verified | A statement of the money the buyer brings, in cash or as a down payment | 90 days |
| Identity verified | An ID check with Stripe, or before there was one a government photo ID | A year; a photo ID until the day on it, at most a year |

- A paper is a PDF of up to 25 pages, or photos of its pages, which become one PDF. Approving it gives the badge in the same step. The reviewer
  copies the day from the paper, and a badge never counts longer than its kind can. A newer paper replaces one that still waits,
  and the older badge counts until the newer paper is approved. When a paper is withdrawn, rejected later or runs out, its badge
  ends.
- A badge about money counts for homes up to the price its paper is enough for, which the reviewer writes down. A buyer who looks
  for more reads that, and what helps; sellers do not see the badge until the budget is lower or a paper for more is approved.
  Beside a letter of intent the price of the letter decides. Sellers never learn the amount, or that a badge is missing.
- A buyer who pays cash and has the funds badge is shown as "Cash buyer, verified funds". Without it the page says "Cash", which
  nobody has checked.
- Sellers see the badge and its date, never the paper. On the buyer's page and beside a letter a badge opens and says what LiberDoor has
  seen and what the badge does not promise. The buyer is reminded 14 and 3 days before it ends.
- Not offered: deposit made, deal completed, no contingencies. LiberDoor has no evidence for them.

## Searching

- The filters describe **the seller's home**: price, beds, baths, size, type, condition, features, year, lot, place. A buyer
  fits when every wish they stated is met. What the seller did not say counts against nobody. Four more are about the buyer:
  how they pay, how soon, which badges they have, and whether the seller has invited them yet, to the chosen home or at all. What
  a kind of home does not have is not asked for: land has no bedrooms, a condo no lot.
- With one of the seller's homes chosen, every card says how it fits. What the home does not say yet stands once over the cards,
  with how many of these buyers ask for it. After the buyers who fit come close matches: they miss one
  wish by a little, a tenth of the price for example, and say which and by how much. Another kind of home or a place far away is
  never close.
- When nobody fits, LiberDoor names the one change that brings the most buyers, and an approved seller asks with one press to hear
  of new ones. Below stand up to twelve buyers who want the place all the same, and each card says what doesn't fit.
- Order: best match, newest, highest budget, recently active. Never by anything about the person. Whom the seller has invited to
  the chosen home already comes last in the best match, and the number of buyers says how many they are.
- The price shows how many budgets include it. Over the list stands what the buyers in it are like together, when they are five
  or more: the typical budget, how many can buy within three months, how many are new.
- A search can be saved with an alert: off, daily from 8:00 in Los Angeles, or at once, which is at most every 15 minutes. Up to
  50 searches for each seller. New in one is who came in or changed what they want since the seller last looked at it, whom it
  did not find then and whom they never invited. An alert goes out only when somebody came whom none has told about yet. Its
  number counts everybody who is new since the seller last looked. Once a home is ready LiberDoor keeps such a search for it by
  itself, with a daily alert. The page of the home says so, and the seller can change or delete it like any other.
- The menu leads back to the search as it was left. Pressed on the map itself it begins anew.
- A seller can save, hide and compare buyers and keep a private note about each. Buyers never learn of it. The buyers a seller
  opened in the last 30 days, and longer with a note, at most 300, stay in a list of their own, by day and without the ones they
  hid. In a long list somebody is found by name or by a word of the seller's own note. A card says when
  one of them has changed what they look for since, with the highest price they had before or the places that are new, or has
  come back. A note has up to 500 characters and saves itself; what did not arrive waits on the seller's own computer. Every
  mark can be taken back.
- A seller opens at most 200 different buyers a day and sees at most 500 in lists. At the end it says so, and whoever was opened
  or shown today stays open. The directory is for finding a buyer, not for copying.

## A buyer's page

For approved sellers and admins. It says what the buyer published, the money, the timing and their own words first, how one of the
seller's homes fits the wishes, with the misses open and the rest folded, and one way to go on: invite, or continue what is
already open. At its end stand up to four similar buyers, chosen only
by what they look for: a place in common, the same kind of home and about the same budget, first the ones the chosen home fits.
The rules of the search hold for them, and they count for the 500 a day.

It starts with the home something is open for, else with one the buyer is still interested in, else with the one the seller used
last. Saved, Viewed and the comparison use that one too. Admins have a way from the page to this person at the desk.

- Whoever paused, was hidden or suspended or blocked the seller, and a buyer who never existed, all get the same answer: "This
  buyer isn't available". Only somebody who paused stays readable for a seller with something unfinished between them, without a
  new invite. In the seller's own lists they keep their name and the seller's note, and why is never said. A seller who blocked
  the buyer themselves reads that, with the way to everybody they blocked.
- A seller can report the page: contact details or ads in the text, somebody who is not a real buyer, offensive or
  discriminating words, or something else. The reviewers see what it said at that moment and what was changed since. They
  dismiss the report, hide the profile or suspend the person. The buyer never hears that somebody reported them, and the seller
  hears that it was looked at.
- It says what the buyer changed since this seller's last visit: another budget and other places by name, everything else only
  as "Updated".
- Buyers see how many different sellers opened their page, as a number. It counts when the page was really on the screen of an
  approved seller, never for an admin.

## A seller's homes

A home in LiberDoor is private. It is not a listing: nobody finds it, and only invited buyers see it.

- The address comes first, and its ZIP code decides whether it lies in the county. The unit is asked for with a condo, townhouse
  or manufactured home. Public records and the map service help to fill in the rest, and what they filled in is marked until the
  seller has checked it. The owner those records name is used to verify the home and shown to the admin who decides about it, never to the seller. One seller has each address once, as many homes as the plan has room for (50 at most) and up to 50 photos of each. Descriptions and captions
  hold no contact details or links.
- **Ready for invites** means: the home is verified, the seller has access and stated that they own the home or may sell it for its
  owner. Price and photos are asked for but not required.
- **A home is verified in one of two ways.** At once, without papers: Stripe has checked the seller's ID, the name on it is the
  owner in the county's records, and the address on it is this home. "Jr" or "Sr" on only one of the two is a doubt and waits for an admin. Or by an admin, who sees a tax bill, mortgage statement or deed with the
  name and address, beside the checked ID. That is the way for a home the seller does not live in, a trust, a company or a record that is old.
  The first way never overrules what an admin has decided, and never decides between two people who claim one address.
- When a checked ID does not settle it, the seller hears that one paper does. Without Stripe's keys everybody goes the second way
  and sends a photo ID as well.
- One of the two papers can be refused alone, with a reason; the other one still counts. A paper can be taken back until it is
  sent for review, then only replaced. An ID can be used for several homes, and each home is reviewed by itself. Nothing is
  added to the papers after the approval.
- A seller without a verified home can prepare homes completely. One whose access is on hold sees them the way a buyer does, with
  the reason, and can't change them.
- Another address is another home. It needs new proof and ends the invites and chats of the old one, which keep showing the home
  as it was. The photo ID comes along, and so do photos and a bill that nobody has reviewed. Once a buyer was invited, the seller
  says whether the address was only mistyped or it is another home; another home starts without photos and needs its own bill.
  Changing a fact ends nothing.
- Once a buyer was invited, the price can be changed, but not removed. Buyers see when something they can see was changed last.
- Two sellers cannot both be approved for the same address. A home that comes back from the archive has to be verified again
  when its address was approved for somebody else in the meantime.
- Archiving a home ends what is waiting or open for it. An archived home can come back; its old chats stay readable. One that
  nobody was invited to and nobody has checked can be deleted for good, with its photos and papers.
- Before anything ends, LiberDoor says how many invites, chats and photos that is, names each tour and letter of intent that ends
  with them, and waits for a yes to exactly that.
- Every home shows what is open for it: invites, chats and letters, and whether it is the seller's turn. A buyer who has asked for
  a tour or has written last comes before more buyers. The menu says how many wait like that.
- Beside the asking price an approved seller sees how many buyers fit at every price. That says what budgets allow, never what
  the home is worth.

## Invites

- Sent by hand, by one approved seller, for one ready home, to one buyer. At most 25 in any 24 hours and as many in 30 days as the
  plan has. The form says how many are left and when the next one is possible. Never automatic.
- The opening is one of four reviewed sentences, kept with its version and its finished words, and a note of up to 500
  characters if the seller wants one. No contact details or links. Before sending, the seller sees exactly what the buyer gets.
  The words the seller wrote last about this home are one press away for the next buyer; nothing is filled in by itself.
- A buyer has 48 hours to reply. The seller sees whether the invite was opened and may send one reminder after 24 hours. LiberDoor
  reminds the buyer 24 and 4 hours before the end. When nobody answered in time, both are told. While an invite is on hold its
  time stands still: afterwards the buyer has at least a day.
- One open invite per seller, buyer and home. After it ended, a new one is possible, and the seller sees how the last one ended.
  The same words to the same buyer about the same home within ten minutes are one invite, however often somebody pressed.
- The buyer sees the whole home: photos, price, facts, description, how it fits each of their wishes, and the exact address with
  a small street map.
- Two to four homes a buyer is invited to can stand side by side: until when to reply, price, facts, and how each fits their
  wishes. Only homes they can still have.
- A buyer can keep a private note of up to 500 characters about each home they were invited to. It saves itself, and neither the
  seller nor an admin ever sees it.
- A reply or a tour request accepts the invite. Declining asks first, needs no reason, ends the invite and tells the seller. A
  seller can withdraw an invite nobody has answered.
- After an invite that ran out or that the buyer declined, the buyer can say once, for 30 days, that they are still interested.
  The seller is told and can invite them again. It is no message and no promise, and it is only offered while the seller could
  invite them.
- The page of an invite stays after the reply and after the end, and says how it ended. Once the seller took the home back,
  archived it, or it became another home, only the facts the invite came with are left, without photos, description and map.
- When the asking price changes, the buyers with an open invite or chat hear of it once the seller has left the home alone for
  ten minutes. The invite says how far the price has moved since it was sent.
- Nobody ever learns that they were blocked. It looks like a buyer who left.

These words stand, once and small, where an invite is sent and where it is answered:

> This is a manual invite only. It is not an offer, escrow instruction, funds custody, or automated transaction.

## Chats

- Only an invite opens one. It has exactly two people and is about one home. For everybody else, admins too, it does not exist.
- Until the buyer answers, the seller can send the one reminder and nothing else. The buyer's first message or tour request
  accepts the invite.
- Text only, up to 2,000 characters. Addresses of web pages are not made into links, and ready-made lines only fill the box. No
  files, photos, calls, reactions, editing or "seen". One check means sent, nothing more.
- Unread is what the other person did after the last line that was really on the screen. The number counts what they wrote, or
  is one when they only did something. An invite nobody has answered counts with the invites, not here. Everybody can mark a
  chat as unread again. Muted and archived chats do not count, and muted ones send no mail about messages. Archived ones come
  back as soon as either of the two writes or does something.
- What is written without a connection waits in that browser and goes out by itself within half an hour, from whatever page of
  LiberDoor is open there. After that it asks first. Outside of Messages, LiberDoor says once at each visit that a message was not
  sent, until that was seen in its chat.
- Either can mute, archive, end the chat, block the other or report a message. A block ends everything between the two at once
  and can be taken back in the account; what it ended stays ended.
- A report keeps the message with what was written right before it and up to two messages after it, at most seven in all, and
  says how many earlier ones there were. The reporter hears that it was looked at.
- When a chat ends or is on hold, both can still read it, and it says why in words that give nothing away about the other
  person. What somebody was writing stays there to copy. The other person hears when a chat goes on hold and when it goes on, in the
  same words whatever the cause, and never whose it is. After a no or no reply the way on is there, too: the seller can invite
  again, the buyer can say that they are still interested.
- When the last message has waited three days for an answer, the list says so quietly, and the bell says it once.
- Limits: 20 messages a minute, 120 an hour in one chat, 500 a day. What was sent too fast waits a little and goes out by
  itself.
- Messages can be switched off or opened to a list of people, and then both have to be on it. Without them an invite can only be
  declined.

Next to the box: "Keep it about the home. No sensitive details or payments." And in the details:

> Keep messages about the property, viewing logistics, timing, and legitimate purchase-readiness questions. Do not ask about protected personal characteristics. This conversation is not an offer, contract, escrow instruction, or payment request.

**Tours.** One side proposes up to three times within the next 60 days, from half an hour to two hours long; the other confirms
one or answers with other times. Only the other side can confirm. Times are Los Angeles time, with the reader's own beside it
when it differs. Until somebody picks, the page says that nothing is confirmed, and whoever should pick is reminded once, a day
before the first of the times. The seller can add how to get in, which then stands on the confirmed tour. A confirmed tour can
be added to a calendar, gets a reminder the day before, and from the calendar an hour before, and can be changed or cancelled by
either; it stands until both agree on another time. The buyer gets the way there, and two tours at once get a hint. After it,
both are asked how it was: the buyer can begin a letter or end the chat because the home is not for them, and either can say
that it didn't happen and suggest other times. Both hear when all suggested times have passed without an answer, and when an
agreed tour is on hold. On the way there the box offers "On my way", "Running late" and "I'm here". `/tours` shows all of one's
own, the next one first; one that the other person called off stays there until its time is over.

## Letters of intent (LOI)

A letter of intent helps two people agree on terms before somebody prepares a contract. **It is not an offer, a contract or a
signature, and LiberDoor never says it is.** The words are fixed: "Submit LOI", "Submit counter", "Agree to terms for contract
preparation", "Terms aligned". Never sign, execute, accept an offer or open escrow.

- Only the two people of an open chat. The buyer writes the first version, and the seller hears of it when it is submitted. Like
  messages, letters can be switched off or opened to a list of people.
- Versions take turns and never change once sent. What is sent is exactly what was saved and reviewed. Drafts save themselves
  and are private.
- 48 hours to answer each version, with a reminder 24 and 4 hours before the end, or later when a hold was in the way. While
  nobody has answered, the author can correct it, which makes a new version, or take it back.
- The first letter asks for the price, the way of paying, the days and who buys. Who pays what starts as the usual split, name
  and email come from the account, and whoever comes back goes on where they left. When the 48 hours would run out before their
  tour is over, LiberDoor says so before it is submitted. The buyer can print or save a copy before submitting it, for an agent
  or a partner. It says that it is a draft.
- After a decline, a withdrawal or an expiry the buyer can start again with the last terms. After an expiry the seller can go on
  as well, and both can propose the same terms again in one step. It stays one exchange with all its versions. When the chat
  ends, the letter ends with it. While the chat is on hold, nobody can submit or agree, but both can decline or take back; the
  48 hours run on, and every place that shows the letter says when it runs out.
- Names, contacts, the lender, the title company and how the buyer pays are the buyer's words. About a loan from the seller both
  have a say. Everything else can be countered. When a seller's counter changes the price, the down payment keeps its share of
  it and is no change of its own. A sum the buyer typed stays as it is.
- The usual terms of an earlier letter for another home can be taken over: days, who pays what, what stays, notes in one's own
  words. Never the price, the money, a commission, a warranty, names, companies, contacts or what the other person wrote.
- The newest letter that can be answered stands in the chat as a card. The seller reads how far its price is from the asking price,
  and each term that needs it explains itself on demand.
- A seller with several letters for one home sees them side by side.
- A letter with a loan names the lender and needs a pre-approval, both to submit it and to agree to it: a valid badge, or a
  paper that is still in review. One that was refused or withdrawn does not count. With cash the buyer can show proof of funds,
  which is offered and never asked for.
- The deposit is 3 % of the price. At most 90 days to close.
- Only the seller answers whether somebody died in the home, as the law asks.
- When both agree, both can download the terms as a PDF, the same for both, for whoever prepares the contract, and their own sums
  as a file of their own. The seller can then add who sells, with a contact. The buyer sees it and it stands in the PDF, but it is
  not part of the terms. The page says what usually comes next, with the days and the deposit of this letter, and who else the
  person is still talking to about the home, or about other homes. The buyer can pause the profile right there.
- Contract, escrow and closing happen outside LiberDoor. Either of the two can say that there is a contract, that the sale closed
  or that it fell through, and take it back; that it fell through only takes back who said it. The other one is told. LiberDoor does not check it and says so. When it fell through,
  the chat goes on and the buyer can start again. When the seller says that the sale closed, the home goes to the archive as sold,
  and what is open with other buyers ends: they read that the home is no longer available, never why. Who bought it keeps the
  page of the home. When neither says anything, both are asked now and then, at most four times.

**The money** is an estimate, labeled as one, and never decides who owes what.

- The buyer sees the cash they need, the seller what remains for them, each with every line behind it. Unknown costs are named,
  not guessed as zero. What the buyer pays for things that stay counts on both sides.
- Defaults: escrow $300 plus $1.75 per $1,000 for each side, title insurance 0.25 % of the price, other closing costs 0.2 % for
  each side. A real quote replaces them.
- Transfer tax: $0.55 per $500 to the county. In the City of Los Angeles also $2.25 per $500 to the city, and Measure ULA, paid
  by the seller: 4 % of the whole price above $5,400,000 and 5.5 % from $10,900,000 (July 2026 to June 2027). Whether the home
  is in the city is asked, with a suggestion from the map, and never assumed from the mailing address. The rates change every
  July. That other cities add a tax of their own is said, without a rate.
- **What somebody pays only themselves is theirs alone**: what the seller pays their own agent, and the other closing costs of
  either side. The other person never sees it, not even through a sum, and it can change at any time without a new version. It
  is kept with the home and counts in every letter for it.
- What the seller still owes on the home stays in their browser.
- Amounts in a version that was sent are never worked out again with newer rules.

## Notifications and mail

- The bell shows how much is unread and the five newest; its page has everything, by day. The menu counts unread messages,
  without muted and archived chats and the one that is open, invites that still wait for this buyer's answer, buyers who wait for
  this seller's, and an admin's open decisions. What arrives while LiberDoor is open is announced once, in a short line, and appears by itself. Nothing old is
  announced again.
- Every notification leads to the thing itself, also after that has ended. It is read when it is opened, when its page is opened
  in any other way, or with "Mark all read". Looking at the list marks nothing.
- The bell says how things stand and not how they went: something newer about the same chat, home, badge, saved buyer or
  saved search takes the place of what nobody has read yet. An end is named ("Reply by Sat, Dec 26, 11:00 AM PT"), never how long there is.
- A mail goes out only for what cannot wait, and not when it was already seen on LiberDoor, was switched off, is no longer true, or
  nobody could act on it because the deal is on hold. That a letter is on hold, and that it no longer is, does go out.
- A published buyer without an invite for two weeks hears once how many sellers have looked and what is most likely to help. A buyer
  whose last place LiberDoor has closed hears that sellers can't find them anymore, also by mail.
- A seller hears when a buyer they have saved looks for something else or is back, at most once a day for each. When a chat with
  open or agreed terms ends, whoever did not end it gets a mail, unless the one about their tour says it already.
- A mail says that something happened, and until when there is an answer to give or when a tour is, and nothing more: no names,
  addresses, amounts or messages. Only the mails about a plan say what it costs. What comes within five minutes about one topic is one mail. Every kind can be switched off, in
  the account or with one press in the mail, except what concerns signing in, the account itself and whether sellers can find
  somebody.

## Accounts

- Logging in and signing up open over the page somebody is on and lead back to it. Whoever was logged out meanwhile is told so.
- Signing up is one short form: buy, sell or both, the name with how others will see it, an e-mail address, and a password of at
  least 12 characters. A name of one word is asked about once and then taken. A buyer then starts in their profile, a seller at
  adding a home.
- The account belongs to its sign-in id, not to an e-mail address. Changing the address or signing up with an old one never
  moves anything from one person to another. The old and the new address both confirm a change.
- A mail with an 8-digit code confirms a new account and lets somebody set a new password, in any browser. The link in it logs
  in only the browser that asked for it; anywhere else it asks for the password as well. A new password logs out every other
  device.
- No answer reveals whether an address has an account; only its own mailbox hears of it.
- `/account` has the name and how others see it, the address, the password, the other devices, which mails to get, blocked
  people and, for sellers, where their approval stands. Changing the address or the password needs the current password.
- Closing an account takes one press and a yes, after reading what of theirs ends with it. The person is logged out everywhere, nobody
  finds or can write to them, and what was open ends. Whoever talked with them can still read the chat. For 30 days an admin brings it
  back when they ask. Then everything personal is deleted for good, also at Stripe. What they wrote to others stays there under "Deleted
  account" until the others have left, too.
- Everybody can download what LiberDoor knows about them.
- Signing up means being 18 or older and agreeing to the terms of use and the privacy policy, which stand at the button and at `/terms`
  and `/privacy`. When these change in a way that matters, everybody is asked once to agree to the new ones.
- Admins log in with a code from their phone as well.
- A name that a review relied on is changed by LiberDoor, not by its owner.

## Reviews

- Ownership of homes, buyers' papers, changed hidden profiles, reports, and sellers whose access somebody has decided about before
  wait in one list: urgent reports first, then the oldest. Every no has a reason, which the person reads.
- A report about money, fraud, threats or discrimination reaches every admin at once, in the bell and by e-mail.
- An admin can give a seller access without a verified home, after reading what nobody has checked.
- A seller who was turned down can ask again, three times in seven days. One whose access is on hold cannot.
- Admins find everybody by name, e-mail address, code or the address of one of their homes. They can hide a profile, put a seller's access on hold, end an invite
  or a chat, hide a message, and suspend and restore accounts, always with a reason.
- Hiding a profile or holding a seller's access, also after an approval by mistake, only pauses invites and chats. Suspending an account ends them for good;
  everything else is as before when it is restored. A hidden profile comes back to the reviewers when its buyer has changed it,
  with what is new beside what stood there.
- Admins give each other the role and take it away, but nobody their own, so one admin always stays. While there is another
  admin, nobody decides about their own home, papers, access or profile, or a report they made or are the subject of, and
  nothing tells them that somebody has reported them. Of the only two admins, one who has reported the other decides that
  report.
- An approval needs its papers to have been on the screen, and nothing is approved for somebody who is suspended. Taking an
  approval or a badge back always works. A home sent in without one of its papers goes back to its seller instead of waiting.
- An approval given by mistake, of a home, a badge or a seller, is taken back without anybody having to send anything again: the
  case waits for a decision once more. That is not offered for the badge of an older paper once its buyer has sent a newer one. For any other reason, only the
  paper it is about has to be sent again.
- An address is verified for one account at a time. While two people claim it, each case names the other.
- The papers of a case that is decided stay shut until an admin asks for them.
- Whoever wrote a message that is hidden hears that it was removed and why, never that somebody reported it.
- A name that stands on papers can only be changed by an admin, on request. The person hears of it.
- Two admins at once do not undo each other: nobody decides over something they have not seen.
- Everything an admin decides, and every private paper they open, is recorded.

## Fair and private

- Nothing filters, sorts or describes people by race, color, religion, sex, gender, orientation, family, origin, disability,
  age, source of income or anything that stands for one of these. Fit is about the home and the ability to buy it.
- Papers are private: their owner and an admin with a reason. They never appear in a link, a mail or a log. LiberDoor keeps and shows
  only pictures it has made of them, never the file that was sent, and deletes those 30 days after they stop counting.
- LiberDoor is not a lender, broker, escrow holder, adviser or closing agent and never sounds like one. A badge promises no loan and
  no deal.

## Testing mode and test people

Until launch, only the team uses LiberDoor. **Testing mode** (owner, 16 October 2026) is one setting for that time. While it is on:

- Everybody who signs up becomes an admin and an approved seller.
- A home can get a "Test approval, ownership not verified" for the address it has now, and a buyer can take a test
  badge for 24 hours. It never replaces a real one.
- Messages and letters are open to everybody, and search engines are kept out.

All of it is labeled as a test, and counts like a real approval so that the whole way can be tried. When the owner turns the one
setting off, homes, badges and sellers fall back by themselves within a minute, and one press on the admin desk decides who
stays an admin. The launch check fails while it is on.

Made-up people never use real papers or contacts and are gone before launch. An account made to show the site has an address at
example.com, where nobody can have one, and is called "Demo account" wherever somebody meets it.

## What LiberDoor does not do

Escrow, or any holding or moving of money for a home: the only payment is the one for an ID check. Signatures or purchase contracts. Automatic invites, offers or answers. Bulk messages.
Loans or credit decisions. Public listings or public buyers. Reviews of people, estimates of a home's value or a monthly
payment, schools or commute (they stand in for who lives there). Data from the MLS.

## Only with the owner's word

More invites or other limits. Another way to approve sellers or to earn a badge. Buyers visible to search engines, or more of
them to guests. Messages outside an invite. Any other payment, escrow or a lender's service. Other paid features. Other places or kinds of
property. New texts for openings, letters or anything that sounds legal: counsel reads those before launch.

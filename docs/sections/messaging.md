# Section: Messages and tours

Every invite has one chat, which the code and the database call a conversation. In it buyer and seller write to each other, agree on
tours, and see what happens to their deal. It should feel like the messenger on a phone: open, type, gone.

## Where things are

- `app/messages`: the layout holds the list, which stays while chats change; a page reads its chat and
  `components/messaging/pane.tsx` shows it. `where.ts` goes from one to the next in the browser, without a new page.
- `server/messaging`: `chats.ts` the list, its search and what stands about one chat; `thread.ts` everything an open one needs, in
  one answer; `messages.ts` sending; `settings.ts` read, unread, mute, archive; `actions.ts` end and report; `unread.ts` what counts
  as unread; `jobs.ts` reminders, holds and closing past tours; `limits.ts`. The routes are in `app/api/conversations`.
- `server/tours`: `tours.ts` every step of a tour, `list.ts` all tours of somebody, `calendar.ts` the file for a calendar.
  `lib/tour-times.ts`: the clock in Los Angeles. `app/tours` shows them all: `tour-list.tsx`, sorted by `tour-parts.ts`. What one can
  do about a tour is in `tour-actions.tsx`, the same there and in the chat.
- In the browser, `components/messaging`: `state.ts` what is known, `sync.ts` when the server is asked, `outbox.ts` sending, drafts and
  what has not arrived yet, `arrange.ts` days and bubbles, `next-step.ts` what is waiting, at most two things, `foot.tsx` the box to
  write in, or why there is none and what can be done instead.
- Words and limits: `lib/deal-text.ts` for events and endings, `messages-text.ts` and `tour-text.ts` in `packages/validators/src`.

## Rules

- Only the two people can open a chat. For everybody else, admins too, it is "not found", like one that does not exist.
- The buyer's first message, or first tour times, accept the invite. Until then the seller waits and can send one reminder. No is a
  button of its own, and no ready-made line says it.
- On hold or ended, everything can still be read, and what needs an open deal is gone from the page; what somebody was writing stays
  there to copy. A block and a suspension look like an ordinary end or a pause, in the raw answers too: about the deal only
  `dealState()` leaves the server. Somebody who closed their own account is said to have left, and a seller who sold reads
  that the sale ended the other chats. After an invite without a yes the foot leads on, as `server/invites` allows it: the seller can
  invite again, the buyer can say once that they are still interested.
- Unread is what the other person did after the last line that was really on the screen, until the reader writes there or ends the
  chat. What the reader does elsewhere, such as a new price or a yes to a tour under Tours, leaves messages unread. The number
  counts what they wrote; when they only did something, it is 1. Muted and archived chats and the one in front of somebody do
  not count, and before the buyer's first reply there is only the invite, which counts at Invites.
- "Mark as unread" puts the newest line of the other person back. An archived chat comes back with the next line of either of them.
- The browser gives every message its `clientMessageId`. Sent again it is still one message, also after a reload or the end.
- One email per silence: the next one only after they have looked, and then the one that still waits goes. None when it was read, is
  muted, or they are there. One that could not be sent makes room for the next.
- 20 tries a minute, 120 messages an hour in one chat, 500 a day. Tour times count as a message. What was sent too fast waits here
  and goes out by itself as soon as the server takes it.
- A tour begins with up to three times, from half an hour to 60 days ahead. Only the other person can pick one. New times replace
  open ones; an agreed tour stands until another time is picked, somebody calls it off, or it is over. Two tours at once get a hint.
  A note to the times is a message like any other. Whoever should pick hears it once more a day before the first of the times, and
  the page says to the other one that nothing is confirmed yet.
- **How to get in** is a message of the seller that begins with `WAY_IN` (`lib/tour-times.ts`). While a tour is agreed the box offers
  those words, and the newest such message also stands on the tour, in the chat and under Tours. Removed by an admin, it is gone
  there too.
- Everybody reads tours in Los Angeles time, and their own beside it when it differs. The buyer gets directions as long as the home
  is the one of the invite (not `isPast`). The calendar file with the address is for the two of them, while the tour stands.
- A tour somebody else called off, or that ended with its chat, stays struck through until its time is over, so that nobody goes
  there in vain. After a tour both are asked how it was: the buyer can begin a letter or say that the home is not for them, which
  ends the chat, and either can say that it did not happen. When all suggested times have passed, both hear that. From three hours
  before a tour the box offers "On my way" and the like, and after terms aligned the "+" menu asks about the agreement and the
  escrow company (`readyLines()`). Among the past ones each chat is there once, with its last tour.
- An agreed tour on hold stays, and nobody should count on it: both are told a day before or as soon as it is so, and again when the
  hold is over in time, each time there is a hold. Never who is on hold, or why.
- At the end stands what goes on (`next` in `thread.ts`): for a seller the same buyer again or another home, for a buyer to say that
  they are still interested, or whether other sellers can find them.
- The newest letter somebody can still answer is a card among the messages, with its price and its end; older ones are lines. For a
  week after a letter came to nothing the head of the chat leads to the next one, also beside a tour. Before the first one a buyer
  finds "Write an LOI" there.
- **Holds**: the job "Tell people of holds" compares how each chat stands with what the bell has said last, so no cause has to think of
  it. The other person reads that the chat is on hold, or goes on, the same for every cause. Whoever it is about is left out: they were
  told the reason itself. Only somebody with an open letter there gets a mail. A block or a suspension ends a chat and is no hold.
- **Silence**: a last message without an answer says "Waiting for your answer" in the list after three days, and the bell says it
  once in each silence, without a mail. Not while a tour or a letter is going on, which have reminders of their own, not once terms
  are agreed, and not in a muted or archived chat.
- Resting a finger on a message opens its menu, as the button beside it does. Whoever was logged out while writing logs in from there
  in the same tab, comes back to the chat, and what was written goes out.
- Addresses of websites are not links. A report keeps a copy of the message and the lines around it for the admins.

## Easy to get wrong

- A live hint says that something happened, not what: `seq` is its line, or the reader's marker for "read". `sync.ts` asks only when
  that is not here yet, and first waits a moment for the answer to what was sent from here. Hints get lost without a sign when the
  live service reconnects to the database, so the page also looks by itself twice a minute.
- Answers overtake each other. Each read takes a number, and an older answer may fill in lines but not say how things stand.
  `moderatedAt` tells whether the lines here still say what an admin has hidden since.
- A page can break off on its way to the browser. Take what it brings through `broughtBy()`: then the chat is read once more by
  itself, and no error page takes the place of all messages.
- What was on this screen is read at once. Answers the server gave before it heard of that are raised to it; later ones are right
  even when they say less, because the chat can be marked as unread in another window.
- What time has ended is over at once: ask `stateNow()` and `tourState()`, never the stored status. The jobs come later.
- The first picture is drawn on the server, which knows neither the reader's clock nor their zone. Take both from `useClock()`, and
  write times with `clock.ts` or `lib/tour-times.ts`.
- The lines are laid out from the bottom up (`column-reverse`): the newest is at scroll position 0, older ones are below zero. A line
  that a search has found opens among those around it (`visit` in `state.ts`), until the reader is back at the newest part. The tours
  and letters that lines are about are kept once for all of them (`about`), because an answer at one place changes every other.
- The list keeps its order while somebody is about to click in it or walks through it with the keyboard.
- Drafts and unsent messages are kept in this browser for `currentPerson()`, and removed once somebody else opens Messages in it.
  What waits goes out from every page of LiberDoor: the frame asks `isWaiting()` with each page and whenever somebody comes back to it,
  and loads `outbox.ts` only then. What cannot go out stands in its chat. On another page a toast says so, once for each time LiberDoor
  is loaded, until it was seen there.
- `data-chat` on an open chat tells the frame what is in front of the reader, for counts and pop-ups.

`npm run journey -- messages` walks through it with two people at once, and with another buyer of the same seller who must not learn
of it. The rules are held by the database tests in `server/messaging` and `server/tours`, sending and reading by the tests beside the
browser files.

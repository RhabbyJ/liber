# Section: Interface

The shared look and the shared parts. What the owner likes and rejects is in `docs/DESIGN.md`; this note is about how it is built.

## Where things are

- `app/styles/tokens.css`: every color, size, radius, shadow, duration and layer. Nothing else holds a literal one.
- `app/styles/base.css` and `ui.css`: elements and the shared classes (`.stack .cluster .spread .split .rail .side-scroll .action-bar
  .card .rows .row .chips .meta .soft .fine .button .link`). `shell.css`: the frame around every page.
- `components/ui`: the parts below. `components/shell`: header, navigation, bell, account menu, footer.
- `components/home`, `components/buyer`, `components/area`, `components/people`: a home, a buyer, a place, a person, each drawn once
  for all pages.
- A part's own styles are a CSS Module beside it, made of tokens. No new global classes.
- `lib/format.ts`, `home-text.ts`, `deal-text.ts`: every number, date, fact and status in words. Never write one yourself.

## The parts

| For | Use |
| --- | --- |
| A page | `<Page title description actions back tabs width>`: one width, one `h1`, the footer |
| Pages that belong together | `<Tabs>`; the current one is found by its address |
| One message about the page or a form | `<Alert tone>`; nothing to show: `<Empty>`; loading: `loading.tsx` with `<PageSkeleton>` or `<Skeleton>`, `<Skeleton card>` for a white card. React can show it for 300 ms although the page is ready, so everything stands where it will be. It covers every page below its folder: the one of a list lives in `(list)/` with its page, or whoever opens a detail from elsewhere sees the list first |
| A state | `<Status tone>`: the dot has the color, the word is ink. Something that was checked: `.mark`, the `verified` icon (a green shield) and a word in ink |
| A form | `<ActionForm>` with `<Field>`, `<Input>`, `<Textarea>`, `<Select>`, `<NumberInput>`, `<Segments>`, `<Chips>`, `<SubmitButton>`, and `<LeaveButton>` for "Cancel" beside it |
| One question at a time | `<StepsCard>` with `<Question>` and `useQuestion()` from `steps.tsx`: the whole screen on a phone, a card from a tablet on |
| Something sent without a form | `call(action, fields)` with `useSending()`: the page can be left meanwhile |
| A refusal without a place on the page | `toastRefusal(refusal)`, which offers to log in when the session has ended, and "Load page" when the page is outdated |
| A page that somebody else can change | `useFreshPage({ asOf })` from `lib/fresh-page.ts`: read again on live hints, after Back and when an overlay closes |
| A page that is dear to read again, or a note on many pages, that changes only with a notice | `<NewsRefresh asOf>`: read again once when the bell has something newer |
| Something of one's own has changed on the page below | `useRefreshBelow()` from `overlay.tsx`, never `router.refresh()` (see below) |
| A page that says everything another one would say | `<Shows pages>`: notices that lead there are read as well |
| A question or a small task over the page | `<Dialog>` with `<DialogBody>` and `<DialogFoot>`: a sheet on phones, which stays above the keyboard and which a finger pulls down. Without `onClose` it has to be answered |
| Something that cannot be undone | `<ConfirmButton>`: says what will happen and to whom. The red button in it is a `<DangerButton>`: a press in its first half second was meant for what stood there before, and does nothing |
| A menu or a panel beside a button | `<Popover role="menu">` with `.menu-item`, `.final` for what ends or deletes something, or `<Popover>`. A press on a link in it closes it, and so does another page |
| A part of your own that comes and goes | `useSoftLeave(ref)` (see below) |
| A link that stands alone, not in a sentence | `.link.alone`: 44 px for a finger |
| A price or a range | `<Slider>`, `<RangeSlider>`, always with a `<NumberInput>` for the exact amount |
| A way past a long list for the keyboard | `<SkipTo id>` |
| Double clicks | nothing to do: `lib/second-click.ts` leaves the second half out, on whatever the first one brought there and on switches. A button that is there anew after every press, but may be pressed quickly, says `data-again=""` |
| A press or a letter before the scripts are there | nothing to do: `lib/early.ts` does it again (see below) |
| "It worked" | `toast("Saved")`, with an undo where there is one. Somebody goes on with the same thing: `dropToast(about)`, because the old undo is out of date |
| Back to the list it was opened from | `<BackLink>`: a step Back where the browser came from there, so the list stands as it was, otherwise a link. `<Page back>` and the overlays have it already |
| On to another page afterwards | the action returns `{ next: "/…" }`, never `redirect()`: that would fetch back whoever has gone elsewhere |
| Times | `<Ago>` (with `sentence` in the middle of a line), `<TimeLeft>`; both keep themselves current. Anything else that counts from now: `useNow()` |
| A person | `<Avatar>`, `<BuyerLine>`: initials on the person's own color, never a photo |
| A home | `<HomeLine>`, `<Gallery>`, `<HomePhotoView>`: a picture that is not that home says "Sample photo". A home that was taken back (`isPast`) has no picture at all: a sample would show another house |
| Where a home is | `<HomeMap>`: the streets with a pin, and a link to the map app. Only for people who may see the address |
| A page over the one it was opened from | a folder `app/@overlay/(.)<segment>` with a page and a `loading.tsx`, its name in `components/ui/panel.ts`, and its look and skeleton in `components/shell/overlay-frame.tsx` (`form`: as narrow as a dialog, for a form of a few fields). Every page loads that skeleton, so it stands in a light file of its own. The page itself starts with `<DetailBar>` |
| A link that leads, or can lead, to such a page | `<PanelLink>`: the panel is there with the press, with the skeleton of the page that is on its way. The first such link on a page loads the scripts for all of its kind once the browser is idle; `prefetch` loads the page itself ahead, too |

`<ActionForm>` keeps what was typed when the server refuses, puts each message beside its field, focuses the first wrong one,
shows the success as a toast, and then does `onSuccess`, also when the answer brings a page without the form. `onRefused` hears
every refusal; one that comes after the person has left is said as a toast, except from a form with `attempt`, for logging in and
the like, because they have given that try up. `call()` answers in the same shape when the
connection is lost, the session has ended or the site was updated meanwhile. A link to the login that leads back is
`loginFor(path)`, inside a message `<LogInLink>`.

Without a connection an action is refused at once, and links and refreshes wait until it is back, with a note that says so
(`useOffline` in `next.config.mjs`). Next.js would hold such an action back and send it hours later; `instrumentation-client.ts`
prevents that. It also gives an action up after 30 seconds without an answer, because the next one waits behind it. When only the answer got lost people press again, so doing an action twice must do no harm: check the state, or keep
it unique in the database.

Two people can use one browser. Whoever logs in in one tab is logged in in all of them, with pages of the other person still open.
So every form and request says for whom its page was made, and the server refuses when somebody else is logged in by now
(`lib/whose-tab.ts`, `server/core/person.ts`). `<ActionForm>` and `call()` do that by themselves; a `fetch` that changes something, or
returns something private, needs the header `PERSON_HEADER: currentPerson()`. What a module remembers about somebody while the tab is
open is forgotten with `onPersonChange()`.

## Before the scripts are there

On a slow phone a page can be seen and used for some seconds before its scripts are there. What somebody types, ticks or presses in
that time counts, once and in its order. `lib/early.ts` notes it from the first moment on (its text stands at the top of every page)
and does it again as soon as React has taken over that part of the page. Whoever types on in a form after pressing its button
takes that press back: it would send half a sentence. No part needs a cure of its own. What it needs from you:

- A form that only scripts can send has `method="dialog"`. Without a method the browser sends it itself: the page starts again, with
  the words in its address. `<ActionForm>` and forms with a real address go out without scripts.
- A box that comes with the page and saves by itself has `autoComplete="off"`. After "reload" browsers put back what stood there
  before, and nobody would hear of it.
- The first picture of a page is the one that stays. Times count from the moment at which the server wrote the page (`useNow()`), and
  what only a browser can know, such as the reader's time zone, may change words, but moves nothing. On the build the walk `frame`
  looks for what moves when the scripts arrive.
- With `next/dynamic` the `import()` stands inside of its call. Only then does Next.js send the styles along with a page that
  begins with that part.
- An address that only leads elsewhere is a line in `redirects()` of `next.config.mjs`, or a `route.ts`. A page begins with its
  frame, and after that only scripts can lead anywhere.

## Layout

- Breakpoints: 480, 640, 768, 1008, 1280, 1600. A white bar lies on top of every page. From 1008 the navigation is in it, below that
  in a bar at the bottom. `--bar-h` and `--tabbar-h` say what is covered at this width.
- Page widths: `--page-wide` 1240 for what the navigation leads to and for details with a `.rail` (368), `--page` 1040, and
  `--page-narrow` 848, as wide as the column beside a rail. For whoever is logged in all start at the same left edge, so that the
  title stays in place from page to page. The map and the messages fill the window instead (`[data-fixed-page]`); every other page
  has a scroll bar, also a short one, or the next page would jump.
- A page is a gray ground with white cards: `.section` for a part of a page, `.card` and `.rows` for things in a list. Nothing white
  lies on white: in a card or a dialog `.rows` have a line around them instead of a shadow.
- Sizes and line heights are in rem, so that they grow together when somebody has chosen larger letters in the browser. A box
  with text in it has a `min-height`, not a height.
- On phones the main action stays at the bottom and panels become sheets. A page with an `.action-bar` has no tabs there, and with a
  `<DetailBar>` the logo scrolls away: both follow from the bar alone (`shell.css`). A bar that is not needed yet has `hidden`.
- `--inset` is the way from the edge of a card that fills the page to what is on it, `--gutter` that from the edge of the window. The
  bar at the top and the chat list begin at the gutter, too.
- On a phone on its side (below 1008 wide and 500 high) at most one bar stays in view: the top bar scrolls away with the page, the
  navigation goes where there is an `.action-bar`, and the map and an open chat get the whole window.
- Messages (`toast`) stand at the bottom, above whatever `.action-bar` or `[data-floating]` button would be under them, however
  high it is. A bar that rests in the middle of the page does not move them.
- Pages can be printed: the frame, bars, buttons and tabs stay off the paper (`@media print` in `ui.css`). A page that is as
  high as the window and scrolls inside (the search, a chat) needs rules of its own, or only one screen of it comes out.
- 1100 wide is the tightest: beside the map the list has 390.

## Browsers

The oldest that have to work are those of Next.js itself: Chrome and Edge 111, Safari 16.4, Firefox 111. They have to work, not to
look the same. What they lack has its other way in one place, and the linter refuses the direct use: popovers in
`components/ui/float.ts`, a time limit together with a cancel in `lib/deadline.ts`. Without `:has()` (Firefox before 121) the real
checkbox shows what is chosen, and no layout may hang on it. Safari writes a narrow space before "PM", and React would draw the page anew because of it: times
come from `lib/format.ts` or go through its `together()`, which also keeps a day and a time of day on one line. So what is taken
apart again is split at `\s`, and a test compares the `plainSpaces()` of it.

A browser that translates the page puts elements of its own in the place of our words, and React would fail at them.
`lib/translated-page.ts` puts the words back just before React touches them.

## What closes

React takes a part off the page at once, and that is right: the keyboard is back where it was, and Back, the next press and the next
dialog find a page without it. So nothing waits for a motion to end. `components/ui/leave.ts` shows what has gone once more for 0.16
seconds, as a picture that nobody can press, reach or hear, and `.leaving` in `ui.css` says how it goes. Dialogs, overlays, popovers
and toasts do that by themselves. A part of your own calls `useSoftLeave(ref)`; with `inPlace` the picture stays in the part's own
box, and its module says how it goes (`[data-leaving]`). The picture is no `dialog[open]`. Whoever asks for a part `inPlace` by its name
adds `:not([data-leaving])`.

## Easy to get wrong

- Green fills, and what lies in it is `--on-green`, white: the owner's choice. White is faint there (2.1:1), so it is bold and at least
  as large as in `.button`, `.count` and `.pin`. A button that a page paints white needs `--fg: var(--ink)`. On white and on the pale
  greens text and icons are `--ink`; the green is too faint for a thin line. A `.link` is ink with a green line under it. What is
  chosen lies on `--green-tint-strong` with a line of `--ink` around it. There is no darker green, also not for a hover: the button
  gets lighter.
- One filled button on a screen. The others are outlined, a link, or in a menu.
- A dialog is the browser's own `<dialog>`: everything outside is out of reach while it is open, so it draws its own toasts: the
  ones said since it opened, at the top, away from its buttons. A chat has its own as well, under its head, and there the head says
  that the connection is gone.
- A dialog and an overlay stay open while a form in them is being sent, for ten seconds at most (`isHeld()`), and `<LeaveButton>`
  rests with them: whoever could go back would change what is on its way. Where something is sent without an `<ActionForm>`, give the
  one `locked` and the other `busy`, and draw the part that sends only while it is open. Then `isHere()` tells who has left.
- Browsers close a dialog on the second Escape or Back, whatever its `cancel` event says. Every `<dialog>` that may refuse to close
  needs `useWayOut`.
- Never send inside `useTransition` or `startTransition(async …)`: React holds back every page change, also Back, until it is
  over. `useSending()` does the same without that. Give back what comes last (`return () => router.push(…)`): the button stays
  busy until that page is there, and it is left out for somebody who has gone elsewhere (`isHere()`). `ActionForm` does all of
  this by itself.
- What has the focus must not hide behind a bar. `ui.css` keeps the distance for everything in a `.page`, and none for what stands in
  such a bar itself, or the page would move at every step of the keyboard; a bar of your own that stays in view needs `--above` or
  the numbers there, and the same exception.
- A client component never imports `components/ui/page.tsx`: its footer belongs to the server and would bring the database into the
  browser's code. Give it the parts it needs as `children`.
- Back leads to the place where somebody was. The browser tries that only once, while the page may still be on its way;
  `components/shell/scroll-place.tsx` goes there once it is long enough, unless somebody has scrolled, tapped or typed meanwhile. The
  same file keeps a page in its place when it is only read again: Next.js (16.4) goes to the top then if `pushState()` has changed
  what stands behind the "?".
- Nothing of somebody who was logged out stays on the screen, except next to something they have typed (`lib/typed.ts`). Such a page is
  not read again either, because that would lead to the login.
- A place on the same page is a plain `<a href="#place">`: it takes the keyboard along, which `<Link>` does not. Next.js knows
  nothing of the step it makes, so `instrumentation-client.ts` notes it. Without that, Back changes only the address.
- There is one panel for every page that opens over another one (`OverlayFrame`). It belongs to the frame, so it stays while a
  buyer gives way to the invite form or a login to a sign-up. With nothing over it in between, the page below would take itself
  for the one in front and read itself again.
- Never refresh while an overlay is open, neither with `router.refresh()` nor in an action. After Back to an overlay Next.js (16.4)
  no longer knows which page lies below and loads the whole site anew: the overlay becomes a full page and a message is lost. So
  what lies below rests and reads itself again when it is shown, and a page that can be an overlay itself (`/buyers/<id>`) reads
  the part that changes on its own. `useFreshPage` does both, the second with `read`.
- The order is size, then facts, then name or address: "$850K", "3 beds · 2 baths", "Eagle Rock". The same everywhere.
- A main button is not disabled without a reason beside it. Let people press it and show what is missing.
- Focus has to be visible and return to where it was after a dialog. `outline: none` needs `--focus-ring`; in Windows' high
  contrast mode the ring is an outline.
- Hover styles stand in `@media (hover: hover)`, motion in 0.1 to 0.3 seconds with the tokens and none under
  `prefers-reduced-motion`.
- Dates are Los Angeles time. A page can stay open for days, so anything like "5 min ago" comes from the parts.
- A `className` for a shared part never sets what the part's own module sets with the same weight: the file that was loaded last
  would decide, and that differs from page to page. Two classes, or `:where()` in the part. Every step of a walk looks for this.
- Every selector in a CSS Module needs a class of that module. A bare `[data-old]` stops the whole site.
- Keyframes belong to the file they stand in. A module that names those of `ui.css` gets none, and nothing says so.
- An edge that turns red with a mistake is drawn with `--edge`, which the field sets for whatever stands in it.
- Icons come from `components/icon.tsx` in one stroke width. A new one is drawn for the same 24 px grid.
- Photos in `public/images/homes` are made for LiberDoor and show no real address.

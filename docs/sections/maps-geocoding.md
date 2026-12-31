# Section: The map

One map for the whole site. It shows how many buyers want which place, never a home for sale and never where a buyer lives.

## Where things are

- `components/map/map-view.ts`: the map without React. One camera, and the pins and the panel that follow it.
- `lib/map-county.ts`, `county-drawing.tsx`: the county drawn by us, a few kilobytes in the page itself.
- `mapbox.ts`: loads the street map from Mapbox. Its script comes once the page is idle, on phones also behind the list unless the
  browser saves data; the map itself begins when it can be seen. `outline.ts`: the chosen place.
- `demand-map.tsx`, `pin-panel.tsx`: what people see and press. On phones the panel is a sheet (`use-sheet.ts`).
- `lib/map-goal.ts`: what a search shows before anybody moves the map. `lib/map-names.ts`: which numbers have their name beside them.
- `server/search/pins.ts` decides which pins there are, `lib/map-pins.ts` which of them stand at a zoom.
- `/api/areas/<slug>/outline/<version>`: one outline, merged and simplified by the database. The version in the address changes with
  the outline, so browsers may keep it for good.
- `/api/search/place`: the place a typed street address lies in, for which `server/homes/address.ts` asks Mapbox, or the place
  somebody is in ("Current location"), which our own shapes know.
- `components/home/home-map.tsx`: where an invited home is, a single picture from Mapbox and no map of its own. It is shown whole,
  because cutting it would cut off the logo. A home without an exact position has only the link to the map app.
- `/api/areas/picture?of=<places>`: the aerial picture on a buyer's card. `server/areas/picture.ts` simplifies the outlines and
  `lib/area-picture.ts` writes the address at Mapbox that draws them; ours only leads there, because their terms do not let us keep
  the file. It takes known places only, at most as many as a buyer can name, so nobody has other pictures made on our account.

## Rules

- Our own drawing comes with the page and has everything: pins, panel, dragging, zooming. The street map takes over when it is there.
  Without it (blocked, no WebGL, no key) the page says so and offers another try. A tile that fails later is no reason to take the
  map away.
- A pin stands in the middle of a place and counts the buyers who named that place. Searching the place may find more, because it
  also finds who wants a larger one around it.
- Pins with no room for both become one. Its number counts people, not wishes, so it can be smaller than the sum. The server works
  this out for every zoom, and the group has the name of a town rather than of a ZIP code.
- A pin lists its buyers when pressed: those who fit, and no close matches. Only one that stands for several places and for more
  than four people makes the map go closer instead. Its size follows its number. Places closer than zoom 12.5 can part share one
  pin for good.
- Beside a number stands what it is about, under it where there is room: "Pasadena", "Echo Park 90026" for a ZIP code, "Pasadena
  +3" for several places. A number for six or more places, most of whose buyers do not want the first one, has the name of what
  they lie in: "Westside LA". No name lies on another one or on a number, and the one with the most buyers comes first. The street
  map leaves its own name out there.
- A search with a home begins with the home and everybody who fits it, one with a place with the whole place. No number of
  theirs lies under a button of the map then (`fitClear`). When nobody fits, the map shows what lies around the
  home, and for one without an exact position the places where buyers want its city or its ZIP code.
- Where no number is in view but the list has buyers, because they want a larger place around this one, the map offers to zoom out
  as far as it takes to see them (`furtherGoal`).
- Pins are real buttons with a name and 44 pixels to press, above the map and not drawn into it.
- The buyers of a pin never lie on the pin. Their panel stands above, below or beside it. Where there is no room for that, as on
  phones, the map moves a little and goes back when the panel closes. That is no move by hand. Escape, the Back key of a phone,
  going back to another search and, on phones, pulling it down close the panel.
- Only the chosen place has an outline. ZIP areas and communities have no exact borders; never say they do.
- Choosing a place moves the map, a filter never does. Moving it by hand writes `map` into the address without a step for Back.
- Whoever sees the whole mainland has not narrowed anything down, so Catalina and San Clemente count as well (`pieceOf()` decides it
  for the list, saved searches and alerts alike).
- North is always at the top. Our numbers, the names under them and the piece in the address are worked out for that, so neither two
  fingers nor the keys turn or tilt the street map.
- Nobody gets lost: the map zooms out until the county fits on a phone on its side, and its middle stays near the county. "Whole
  county" is offered to whoever has moved it, never because the window has another size.
- An address is looked up on Enter only, sent as a body and never kept. Only its place gets into the page's address. 60 lookups an
  hour and 200 a day for a person, 15 and 60 for a guest's connection, 3,000 a day for everybody together: each one costs money.
- Where somebody is leaves the browser only when they press "Current location", to about 100 meters, and is not kept either.
- The text about where the map comes from, and the logo, have to stay visible: Mapbox's terms. The pictures on cards have no room
  for it, so every list of them ends with `PictureCredit`.
- A picture on a card costs money from a certain number a month on. Browsers load it when its card comes near, and ask for the
  same places once a day at most.

## Easy to get wrong

- `map-view.ts` keeps three things apart: the goal, which is what the address says and the list is about, where the map belongs
  (`aim`), and where it stands or flies to with room for a panel (`stand`). Only a hand takes the map away from its goal, and
  until the address knows that is `untold`.
- The address hears of it once the map rests, or at the next press beside the map. Next.js gives up the way to a page when the
  address changes meanwhile, so what comes later than its press must be said before the press counts, like the end of a glide
  (`halt()`), or not at all, like an address that was still being looked up (`isOpening()`).
- A new goal, Back or another size end a glide, and nothing of it gets into the address of the next search.
- The street map reports our own moves like anybody else's. Ours carry `OURS`; only the others are "moved by hand". `stop()` ends
  a flight with its `moveend` and a drag without one, and any press on the map ends our flight.
- In a window of another size, after a phone was turned for example, the same piece of the map stays in view. The street map first
  tells about the old camera once more then, so the new one is worked out before.
- The layer with the pins moves into the street map when that arrives, so the focus has to be put back.
- On phones the map is hidden behind the list and has no size. Nothing may be measured or loaded then.
- An address holds the box of the map, and a window of another shape shows more around it. A goal is therefore reached once, by its
  key, and never compared with what is on the screen.
- The middle of the merged outline of a place can lie outside of it. Use the place's own center.
- `lib/map-county.ts` was made from the reviewed border of the county. It is a picture and decides nothing; the database does.

`map-view.test.ts` plays all of this on a stand-in that keeps the rules of the real library (`streets.test-helper.ts`). They were
looked up in version 3.24, so look again with another one. `npm run journey -- search` walks over the map as well, also without Mapbox.

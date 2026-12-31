# Section: Areas

Which places LiberDoor covers, how people find them, and when a buyer's wish and a home count as the same place.

## What there is

Los Angeles County, and nothing outside it: 88 cities, 269 neighborhoods and communities, 304 ZIP areas, 11 regions such as the
San Fernando Valley, and the whole county as a place of its own. All 673 are open.

- `service_areas`: one row per place. Its id never changes; its slug is the address people see (`/?area=pasadena`).
- `service_area_geometry_versions`: outlines, each kept for good. A place points to its current one.
- `service_area_search_terms`: other names people use ("NoHo", "DTLA"). With `part_name` it is the name of only a part of the
  place: Belmont Shore is in 90803, Topanga in 90290.
- `service_area_shapes` and `service_area_overlaps`: worked out from the current outlines, for questions like "which places
  hold this point". `geography_admin.refresh_service_area_shapes()` builds both again.
- `service_area_relationships`: the county's own list of which community belongs to which city. Matching does not need it.

`server/areas/catalogue.ts` holds the list on each server for five minutes, `/api/areas` hands it to the browser once per
visit, and `lib/area-search.ts` searches it there, so suggestions appear while typing. `lib/areas.ts` decides what a place
is called; the county's "Acton (Unincorporated)" is "Acton" on the site, "Silverlake" is "Silver Lake", and a test checks that no
two names are the same.

What the county's list does not say about its places comes from three lists of LiberDoor's own in the migration of 2026-12-24, beside
the regions. `geography_admin.describe_la_county_places()` writes them to the places:

- `la_county_names()`: some 330 names people use. Whoever picks a place by the name of a part is told where that part is.
- `la_county_zip_codes()`: what is in each ZIP code (`lies_in`): the name its mail goes by, and in Los Angeles the neighborhood. A
  number alone says little, so a buyer's wish reads "Echo Park 90026".
- `la_county_towns()`: where the pin stands (`middle_lat`, `middle_lng`) when the middle of the outline is not where people look.

`within` in the list for the browser names the larger places that hold at least 90 % of one, so that nobody adds Encino to the San
Fernando Valley. Two thirds of the Valley are Los Angeles, but it is no part of it: Burbank is not.

## Regions

Whoever would live "anywhere in the Valley" cannot say so with five towns. A region is the sum of cities and neighborhoods that
LiberDoor has anyway, so search, matching and the map treat it like any other place. `geography_admin.la_county_regions()` lists what
each one is made of and what else people call it; `geography_admin.build_la_county_regions()` puts the outlines together.

"Los Angeles County" is the twelfth, made of everything there is, for buyers who are open to all of it. They fit every home, and a
search in any place finds them.

Nobody has drawn official borders for the other names, so the list follows two public maps and never the taste of whoever edits it:

- inside the City of Los Angeles its seven [Area Planning Commission areas](https://services5.arcgis.com/7nsPwEMP38bSkCjy/ArcGIS/rest/services/Area_Planning_Commissions/FeatureServer),
- everywhere else the county's [planning areas](https://arcgis.gis.lacounty.gov/arcgis/rest/services/DRP/GISNET_Public/MapServer/416).

A place belongs to the area that holds at least half of it. Decided by hand: Calabasas and Hidden Hills are in the Valley because
everybody says so (the county counts them to the Santa Monica Mountains); Hollywood Hills, cut in half by the city's line, is in
Central LA; View Park-Windsor Hills is in both Westside LA and South LA, and the Palos Verdes Peninsula is also part of the South
Bay. Malibu, Agoura Hills, Westlake Village, Avalon and the mountains are in none.

## Rules

- A person picks a place from the list. Free text, a radius or the frame of the map never becomes one, and a map provider's
  suggestion never does either: Mapbox only draws.
- Searching a place finds the buyers who want it, or a place that means the same: at least half of the smaller one lies in
  the other. Searching 91604 also finds buyers who want Studio City or all of Los Angeles.
- A home fits a buyer when its position lies in one of the places the buyer named. Without a position its ZIP code counts,
  and whatever that mostly lies in.
- Pins stand in the middle of a place, or at its town when that is more than two kilometers away. Never at a home or a person.
- A buyer names up to five places. The first is the main one. A published profile stays published while any of them is open.
- ZIP areas are the Census Bureau's approximation, not the borders of the post office, and communities have no legal borders
  at all. Never call either of them exact or official.
- Browsers never read these tables; the two routes hand out public facts only.

## Where the outlines come from

`data/geography/los-angeles-county/la-county-06037-2026-07-12-v2` holds the released data with its checksums, made by
`scripts/build-la-geography-dataset.mjs` from public sources: the county's border and ZIP areas from the Census Bureau, cities
and communities from the county. A brand-new database gets it from `scripts/local/stack.mjs` (`loadAreas`): stage, activate the
cities and ZIP areas, activate the communities, build the regions. Each step checks the checksums and stops on anything
unexpected. Production went through the same steps on 2026-07-12 and 2026-10-13.

The names of parts and the towns were compared with the points that the [USGS](https://www.usgs.gov/tools/geographic-names-information-system-gnis)
(public domain) and [OpenStreetMap](https://www.openstreetmap.org/copyright) give for them; those of the towns are from the USGS.

## Changing them

- A name, or what a ZIP code is called: a migration that replaces the list and calls `describe_la_county_places()`. It refuses a place
  that is not open and a ZIP code without a name.
- Another outline, or more places: a new dataset folder and a migration that activates it. Never change a released folder.
  End with `build_la_county_regions()`: it gives the regions the new outlines and refreshes the shapes that matching goes by.
- What a region is made of: a migration that replaces `la_county_regions()` and then builds them again.
- Closing places: count the published buyers who want no other place first. They become drafts and have to choose again.
- `geography_admin.rollback_la_county_communities` and `rollback_service_area_dataset` go back to the state before each
  release. They refuse while a published buyer would have no open place left. Regions are made of these places, so close them
  first.
- Another county needs its own `markets` row, outlines and sources, and the owner's word: `docs/product/V1_DEFINITION.md`.

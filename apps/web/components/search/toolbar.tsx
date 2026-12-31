"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { loadAreas, type Area } from "../../lib/areas";
import { isFiltered, NO_FILTERS, placeName } from "../../lib/search-words";
import type { SavedMarks } from "../../server/search/saved-searches";
import { AreaCombobox, type OwnEntry } from "../area/area-combobox";
import { isOpening } from "../ui/panel";
import { toast } from "../ui/toast";
import { HomeMenu } from "./home-menu";
import { MoreFilter } from "./more-filter";
import { PriceFilter } from "./price-filter";
import { RoomsFilter } from "./rooms-filter";
import { SaveSearch } from "./save-search";
import { useSearch } from "./search-context";
import styles from "./toolbar.module.css";
import { TypeFilter } from "./type-filter";

/** Where the home is, which one it is, and what is known about it. */
export function Toolbar({ children, onArea, onHome, saved }: {
  /** Changes between the list and the map where only one of them has room. */
  children: ReactNode;
  /** False when the search has not gone there, because another page is open. */
  onArea: (area: Area) => boolean;
  onHome: (id: string | null) => void;
  saved: SavedMarks;
}) {
  const { area, change, homes, query, viewer } = useSearch();
  const own = useMemo(() => homes.map(({ address, city, id, name, zip }): OwnEntry => ({
    key: id, line: ["Your home", city].filter(Boolean).join(" · "), onPick: () => onHome(id), search: [name, address, city, zip].filter(Boolean).join(" "), title: name,
  })), [homes, onHome]);
  // Whoever chose another home or pressed a buyer meanwhile does not want the place they had asked for before.
  const chosen = useRef(query.home);
  useEffect(() => { chosen.current = query.home; }, [query.home]);
  const since = (still: () => boolean) => { const before = chosen.current; return () => still() && chosen.current === before && !isOpening(); };
  return (
    <div className={styles.bar} data-homes={homes.length ? "" : undefined} role="search">
      <div className={styles.row}>
        <AreaCombobox
          className={styles.place}
          label="City, neighborhood, ZIP code or address"
          onClear={() => { if (query.area) change({ area: null }); }}
          onHere={(still) => placeHere(since(still), onArea)}
          onPick={(picked) => { onArea(picked); }}
          onText={(text, still) => placeOf(text, since(still), onArea)}
          own={own}
          placeholder="City, ZIP or address"
          value={area}
        />
        <div className={`side-scroll ${styles.filters}`}>
          <HomeMenu onPick={onHome} />
          <PriceFilter />
          <RoomsFilter />
          <div className={styles.wide}><TypeFilter /></div>
          <div className={styles.wide}><MoreFilter /></div>
          <div className={styles.tight}><MoreFilter withType /></div>
          {isFiltered(query) ? (
            <button
              className={`button ghost ${styles.clear}`}
              onClick={(event) => { event.currentTarget.parentElement!.querySelector("button")!.focus(); change(NO_FILTERS); }}
              type="button"
            >
              Clear filters
            </button>
          ) : null}
        </div>
        {viewer.full ? <SaveSearch fromServer={saved} /> : null}
        {children}
      </div>
    </div>
  );
}

/**
 * Looks up a street address and goes to its neighborhood or ZIP code. Answers with what to say when there is none. `still`:
 * nobody has typed or chosen anything else meanwhile.
 */
async function placeOf(text: string, still: () => boolean, onArea: (area: Area) => boolean): Promise<string | void> {
  const found = await askPlace({ text });
  if (typeof found === "string") return found;
  if (still() && onArea(found.area)) toast(`${found.address} is in ${placeName(found.area)}.`);
}

/** Goes to the neighborhood or city somebody is in. */
async function placeHere(still: () => boolean, onArea: (area: Area) => boolean): Promise<string | void> {
  const position = await new Promise<GeolocationPosition | GeolocationPositionError>((resolve) => {
    navigator.geolocation.getCurrentPosition(resolve, resolve, { timeout: 15_000 });
  });
  if (!("coords" in position)) {
    return position.code === 1 ? "Your browser doesn't share your location with LiberDoor. Change that in its settings, or type a place."
      : "Your location couldn't be found. Try again, or type a place.";
  }
  // To about 100 meters: that is enough to name a neighborhood, and nobody needs to know more.
  const round = (degrees: number) => Math.round(degrees * 1_000) / 1_000;
  const found = await askPlace({ at: { lat: round(position.coords.latitude), lng: round(position.coords.longitude) } });
  if (typeof found === "string") return found;
  if (still()) onArea(found.area);
}

/** The place, or what to say when there is none. */
async function askPlace(asked: { at: { lat: number; lng: number } } | { text: string }): Promise<string | { address?: string; area: Area }> {
  const response = await fetch("/api/search/place", {
    body: JSON.stringify(asked), headers: { "Content-Type": "application/json" }, method: "POST", signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null) as { address?: string; area: { slug: string }; error?: string } | null;
  if (!response.ok || !body) return body?.error ?? "Something went wrong on our side. Try again.";
  const area = (await loadAreas()).bySlug.get(body.area.slug);
  return area ? { address: body.address, area } : "Something went wrong on our side. Try again.";
}

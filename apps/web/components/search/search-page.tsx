"use client";

import { EMPTY_SEARCH, type MapBox, type SearchQuery } from "@liber/validators";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { COUNTY, loadAreas, type Area } from "../../lib/areas";
import { keepSearch } from "../../lib/last-search";
import { loginFor } from "../../lib/login-link";
import { COUNTY_BOX } from "../../lib/map-county";
import { SHOWN_A_DAY } from "../../lib/search-answer";
import { factsOf, given, visibleTo, withChange, type Said } from "../../lib/search-facts";
import { HOME_KEYS, searchTitle } from "../../lib/search-words";
import type { MyHome } from "../../server/homes/mine";
import type { SavedMarks } from "../../server/search/saved-searches";
import { rememberHome } from "../buyer/last-home";
import { Icon } from "../icon";
import { DemandMap } from "../map/demand-map";
import { Alert } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { Join, Results } from "./results";
import { SearchProvider, type Search } from "./search-context";
import styles from "./search-page.module.css";
import { SignUpLink } from "./sign-up-link";
import { Toolbar } from "./toolbar";
import { hrefOf, useAddress } from "./use-address";
import { useAnswers, type FirstAnswer, type Viewer } from "./use-answers";

/** What was said by hand about one home does not hold for another. */
const NOTHING_SAID = Object.fromEntries(HOME_KEYS.map((key) => [key, null])) as Partial<SearchQuery>;

/** The map of who wants to buy where, and the buyers themselves: one search, shown twice. */
export function SearchPage({ area: chosen, first, footer, homes, note, saved, viewer }: {
  /** The place the address asks for, so that its name and its outline do not wait for the list of all places. */
  area: Area | null;
  first: FirstAnswer;
  footer: ReactNode;
  homes: MyHome[];
  /** What this person has to know first: why they see less than others, or what to do next. */
  note: ReactNode;
  saved: SavedMarks;
  viewer: Viewer;
}) {
  const { address: { onMap, query: asked, text, unread }, edit, go, here, turn } = useAddress();
  const home = homes.find(({ id }) => id === asked.home) ?? null;
  const query = useMemo(() => visibleTo(viewer.full, asked, home), [asked, home, viewer.full]);
  const { again: retry, answer, bars, current, currentPins, failed, fading, pins, waiting } = useAnswers({ first, here, query, viewer });
  const { area, learn } = useArea(query.area, chosen);
  const facts = useMemo(() => factsOf(query, home), [home, query]);
  const missing = current ? answer?.gone : undefined;
  const gone = useRef(missing);
  useEffect(() => { gone.current = missing; }, [missing]);

  // The menu leads back to this search from every other page. One whose home or place is gone is of no use there.
  useEffect(() => { if (here && current) keepSearch(missing?.length ? EMPTY_SEARCH : asked); }, [asked, current, here, missing]);

  /** What the chosen type of home has no use for, until another type has it again. */
  const aside = useRef<Partial<SearchQuery>>({});
  const change = useCallback((patch: Partial<SearchQuery>, options?: { quiet?: boolean }) => {
    // A home or a place that does not exist is said once, and then leaves the address with the next change.
    const lost = Object.fromEntries((gone.current ?? []).map((key) => [key, null]));
    gone.current = undefined;
    return go(({ query: now }) => {
      const next = withChange(now, { ...lost, page: 1, ...patch }, aside.current);
      aside.current = next.aside;
      return { query: next.query };
    }, options);
  }, [go]);
  const say = useCallback((said: Said) => change(given(said, home)), [change, home]);
  const onMoved = useCallback((map: MapBox) => change({ map }, { quiet: true }), [change]);
  const onArea = (next: Area) => {
    // The whole county is no place of its own. With a home it still means more than the places around it.
    if (next.slug === COUNTY) return change({ area: null, map: home ? COUNTY_BOX : null });
    learn(next);
    return change({ area: next.slug, map: null });
  };
  const onHome = useCallback((id: string | null) => {
    if (id) rememberHome(id);
    change({ ...(id ? { ...NOTHING_SAID, area: null, map: null } : {}), home: id });
  }, [change]);

  const title = searchTitle(query, { area, home });
  useEffect(() => { if (here) document.title = text ? `${title} · LiberDoor` : "LiberDoor: home buyers in Los Angeles County"; }, [here, text, title]);
  // The list belongs to its answer until the next one is there.
  const [shownText, setShownText] = useState(text);
  if (current && shownText !== text) setShownText(text);
  // Logging out on this page loads it anew, so whoever was somebody and is a guest now has lost their session.
  const [account, setAccount] = useState(viewer.id);
  if (viewer.id && viewer.id !== account) setAccount(viewer.id);

  const search = useMemo((): Search => ({ answer, area, bars, change, current, edit, facts, failed, fading, home, homes, query, retry, say, turn, viewer, waiting }),
    [answer, area, bars, change, current, edit, facts, failed, fading, home, homes, query, retry, say, turn, viewer, waiting]);
  const guest = viewer.id === null;
  const href = hrefOf({ onMap, text });
  return (
    <SearchProvider value={search}>
      <div className={styles.page} data-fixed-page="" data-view={onMap ? "map" : "list"}>
        <Toolbar onArea={onArea} onHome={onHome} saved={saved}>
          <button aria-label={onMap ? "Show list" : "Show map"} className={`button ${styles.switch}`} data-floating="" onClick={() => go(() => ({ onMap: !onMap }))} type="button">
            <Icon name={onMap ? "list" : "map"} size={20} />{onMap ? "List" : "Map"}
          </button>
        </Toolbar>
        <div className={styles.list}>
          <Results
            end={<>{guest && answer && !failed ? <Join answer={answer} href={href} /> : null}{footer}</>}
            href={href}
            intro={guest ? (
              <>
                Buyers say what they want, and sellers invite them privately.{" "}
                <span className={styles.links}>
                  <Link className="link" href="/how-it-works">How it works</Link>
                  <span className={styles.buying}> · <SignUpLink className="link" href={href} role="buyer">Looking for a home?</SignUpLink></span>
                </span>
              </>
            ) : null}
            notes={<>
              {account && guest ? <Alert action={<PanelLink className="button secondary sm" href={loginFor(href)}>Log in</PanelLink>} live title="You're logged out." tone="wait" /> : null}
              {note}
              {missing?.length ? <Alert live>{missing.includes("home") ? "We can't find this home among yours." : "We don't know this place, so you see the whole county."}</Alert> : null}
              {unread.length ? <Alert>We didn&apos;t understand part of this link.</Alert> : null}
              {failed && answer && (answer.total || answer.close) ? <Alert action={<button className="button secondary sm" onClick={retry} type="button">Try again</button>} live tone="bad">{failed} These are the buyers from before.</Alert> : null}
              {answer?.spent ? <Alert live tone="wait" title={`You've seen ${SHOWN_A_DAY} buyers today.`}>More tomorrow. You can still open everybody from today.</Alert> : null}
            </>}
            saved={saved}
            selling={homes.length > 0}
            shownText={shownText}
            title={title}
          />
        </div>
        <div className={styles.map}><DemandMap href={href} isCurrent={currentPins} onMoved={onMoved} pins={pins} /></div>
      </div>
    </SearchProvider>
  );
}

/** The chosen place. Its name and box come with the page, with the choice, or from the list of all places. */
function useArea(slug: string | null, chosen: Area | null) {
  const [known, setKnown] = useState<ReadonlyMap<string, Area>>(() => new Map(chosen ? [[chosen.slug, chosen]] : []));
  const learn = useCallback((area: Area) => setKnown((before) => new Map(before).set(area.slug, area)), []);
  const missing = slug !== null && !known.has(slug);
  useEffect(() => {
    if (!missing) return;
    let left = false;
    // Without the list there is still the answer: only the outline and the name are missing.
    loadAreas().then(({ bySlug }) => { const area = bySlug.get(slug); if (area && !left) learn(area); }, () => {});
    return () => { left = true; };
  }, [learn, missing, slug]);
  return { area: (slug && known.get(slug)) || null, learn };
}

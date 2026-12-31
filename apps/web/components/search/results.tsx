"use client";

import { labelOf, SEARCH_PAGE, SORTS, writeSearch, type SearchQuery } from "@liber/validators";
import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { areaInText } from "../../lib/areas";
import { besideStreet, number, shortMoney, together } from "../../lib/format";
import { firstName } from "../../lib/person";
import { homeHref } from "../../lib/property-steps";
import { listed, type SearchAnswer } from "../../lib/search-answer";
import { leaving, saysSomething, sortOf } from "../../lib/search-facts";
import { fitText, unstatedText } from "../../lib/search-text";
import { rememberTrail } from "../../lib/search-trail";
import { buyersText, filterTexts, isFiltered, NO_FILTERS, placeName, withoutText } from "../../lib/search-words";
import type { SavedMarks } from "../../server/search/saved-searches";
import { PictureCredit } from "../buyer/area-picture";
import { useAway } from "../buyer/marks";
import { Icon } from "../icon";
import { useRefocus } from "../saved/use-refocus";
import { Counts } from "../ui/fact-list";
import { Empty } from "../ui/feedback";
import { Popover } from "../ui/popover";
import { BuyerCard } from "./buyer-card";
import { pointAt, usePointed } from "./pointed";
import { PreviewCard } from "./preview-card";
import styles from "./results.module.css";
import { TellMe } from "./save-search";
import { useSearch } from "./search-context";
import { CardsSkeleton } from "./search-skeleton";
import { SignUpLink } from "./sign-up-link";
import { StepDialog } from "./step-dialog";
import { isStillAt } from "./still-at";
import { useListScroll } from "./use-list-scroll";

const Card = memo(BuyerCard);

/** The buyers a search found, beside the map. */
export function Results({ end, first, href, intro, notes, saved, selling, shownText, title }: {
  /** What stands under the last card. */
  end: ReactNode;
  /** What comes before everything else, for whoever is not here for the list. */
  first: ReactNode;
  /** The page's own address: where a buyer's page comes back to. */
  href: string;
  intro: ReactNode;
  notes: ReactNode;
  saved: SavedMarks;
  selling: boolean;
  /** The search whose answer is shown. */
  shownText: string;
  title: string;
}) {
  const { answer, change, current, facts, fading, failed, home, query, retry, viewer, waiting } = useSearch();
  const guest = viewer.id === null;
  const box = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const found = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  useListScroll(box, shownText, guest);
  // Whoever turned the page reads on from the top, unless they have gone on somewhere else meanwhile.
  useEffect(() => {
    if (!current || !turned.current) return;
    turned.current = false;
    if (isStillAt(found.current)) heading.current?.focus({ preventScroll: true });
  }, [current, shownText]);

  const comparing = Boolean(home) || saysSomething(facts);
  // What a number counts belongs to its own search, not to the one that is asked for now.
  const counted = current ? countText(answer!, comparing) : null;
  const [count, setCount] = useState(counted ?? "");
  if (counted !== null && counted !== count) setCount(counted);
  const stands = current || fading;
  // An empty list of another search says nothing about this one.
  const held = answer && (current || listed(answer) > 0) ? answer : null;
  const nobody = current && answer!.total === 0;

  const turn = (page: number) => { turned.current = true; change({ page }); };
  /** For buttons that go away with what they do: the keyboard goes on from the heading. */
  const toHeading = () => heading.current?.focus({ preventScroll: true });
  const act = (patch: Partial<SearchQuery>) => { toHeading(); change(patch); };
  return (
    <section aria-label="Buyers" className={styles.list} ref={box}>
      {first ? <div className={styles.notes}>{first}</div> : null}
      <div className={styles.head}>
        <h1 id="buyers" ref={heading} tabIndex={-1}>{besideStreet(title)}</h1>
        {intro ? <p className={styles.intro}>{intro}</p> : null}
        <p className={styles.filters}>{filterTexts(query).join(" · ")}</p>
        {/* It keeps its line as long as there are buyers, so the cards stand still. */}
        {answer?.total ? <p className={styles.crowd} data-old={current ? undefined : fading ? "fading" : "gone"}><Counts parts={crowdText(answer, guest)} /></p> : null}
        <div className={styles.under}>
          <div className={styles.said}>
            <p className={styles.count} data-old={fading ? "fading" : undefined} role="status">{stands ? count : waiting ? "Looking for buyers" : ""}</p>
            {isFiltered(query) ? <button className={`button ghost ${styles.clear}`} onClick={() => act(NO_FILTERS)} type="button">Clear filters</button> : null}
          </div>
          {held && !guest && held.total + held.close > 1 ? <SortMenu comparing={comparing} /> : null}
        </div>
      </div>
      <div className={styles.notes}>{notes}</div>
      <div aria-busy={waiting} className={styles.found} data-old={held && waiting ? "" : undefined} ref={found}>
        {!held ? failed ? <Empty actions={<button className="button secondary" onClick={retry} type="button">Try again</button>} title="The buyers could not load">{failed}</Empty> : <CardsSkeleton /> : (
          <>
            {nobody ? <Nobody act={act} answer={held} saved={saved} toHeading={toHeading} /> : null}
            <Unstated answer={held} />
            {held.cards
              ? <Cards answer={held} cards={held.cards} href={href} selling={selling} />
              : <Previews answer={held} href={guest ? href : undefined} />}
            {guest ? null : <Pager answer={held} onTurn={turn} />}
            {listed(held) ? <PictureCredit /> : null}
          </>
        )}
      </div>
      <div className={styles.end}>{end}</div>
    </section>
  );
}

function SortMenu({ comparing }: { comparing: boolean }) {
  const { change, query } = useSearch();
  const sort = sortOf(query.sort, comparing);
  const chosen = sort === "changed" ? "new" : sort;
  return (
    <Popover
      align="end"
      label="Sort by"
      role="menu"
      rootClassName={styles.sort}
      trigger={(props) => <button {...props}><span>Sort: </span>{labelOf(SORTS, chosen)}<Icon name="chevron-down" size={18} /></button>}
    >
      {(close) => SORTS.filter(({ value }) => comparing || value !== "best").map(({ label, value }) => (
        <button
          aria-current={value === chosen || undefined} className="menu-item" data-autofocus={value === chosen ? "" : undefined} key={value}
          onClick={() => { change({ sort: value }); close(); }} role="menuitem" type="button"
        >
          <span>{label}</span>{value === chosen ? <Icon name="check" size={20} /> : null}
        </button>
      ))}
    </Popover>
  );
}

/** "42 buyers fit", "42 buyers fit, 3 already invited", or "18 of 42 buyers" while only a part of the map is shown. */
function countText({ all, invited, total }: SearchAnswer, comparing: boolean) {
  if (!total) return all ? "Nobody looks in this part of the map." : comparing ? "No buyers fit yet." : "No buyers yet.";
  const count = all > total ? `${number(total)} of ${buyersText(all, false)}` : buyersText(total, comparing);
  return invited ? `${count}, ${together(`${invited === total && total > 1 ? "all" : number(invited)} already invited`)}` : count;
}

/**
 * What the demand is like, the most telling first: a narrow list has no room for all of it. A few buyers have nothing in common
 * that would not say something about one of them, so there it says who is counted. For guests the words above say that.
 */
function crowdText({ crowd }: SearchAnswer, guest: boolean) {
  if (!crowd) return guest ? [] : ["With a published profile today"];
  const { budget, fresh, soon } = crowd;
  return [
    `Typical budget up to ${shortMoney(Math.round(budget / 10_000) * 10_000)}`,
    soon ? `${number(soon)} can buy within 3 months` : "",
    fresh ? `${number(fresh)} new this week` : "",
  ].filter(Boolean);
}

/** Nobody fits: the one change that brings the most buyers, and hearing about the first one who does. */
function Nobody({ act, answer: { advice, all }, saved, toHeading }: {
  act: (patch: Partial<SearchQuery>) => void;
  answer: SearchAnswer;
  saved: SavedMarks;
  toHeading: () => void;
}) {
  const { facts, home, query, viewer } = useSearch();
  const best = query.map && all ? { label: `Show all ${buyersText(all, false)}`, patch: { map: null } }
    : advice ? { label: withoutText(advice), patch: leaving(advice.drop, facts, home) } : null;
  return (
    <div className={styles.ways}>
      {best ? <button className="button secondary" onClick={() => act(best.patch)} type="button">{best.label}</button> : null}
      {viewer.full && !all ? <TellMe fromServer={saved} onDone={toHeading} /> : null}
    </div>
  );
}

/** What the seller's home leaves open for these buyers. Once here instead of on every card. */
function Unstated({ answer: { cards, fits, previews } }: { answer: SearchAnswer }) {
  const { home } = useSearch();
  const text = home && unstatedText((cards?.map(({ match }) => match && fitText(match)) ?? previews?.map(({ fit }) => fit) ?? []).slice(0, fits));
  return text ? <p className={`soft ${styles.unstated}`}>{text} <Link className="link" href={homeHref(home.id, "details")}>Fill it in</Link></p> : null;
}

/** A list in its parts: who fits, the close matches, and who else wants the place when nobody fits. */
const partsOf = <T,>(all: T[], { fits, others }: SearchAnswer) => [all.slice(0, fits), all.slice(fits, all.length - others), all.slice(all.length - others)] as const;

function Cards({ answer, cards, href, selling }: { answer: SearchAnswer; cards: BuyerCardFacts[]; href: string; selling: boolean }) {
  const { current, query } = useSearch();
  const isAway = useAway();
  const here = useMemo(() => cards.filter(({ changedAt, id }) => !isAway(id, changedAt)), [cards, isAway]);
  const { list } = useRefocus<HTMLDivElement>(useMemo(() => here.map(({ id }) => id), [here]));
  const [fitting, near, others] = partsOf(cards, answer).map((some) => some.filter((card) => here.includes(card))) as [BuyerCardFacts[], BuyerCardFacts[], BuyerCardFacts[]];
  const trail = () => rememberTrail({
    before: (answer.page - 1) * SEARCH_PAGE, href, ids: here.map(({ id }) => id), label: "Map", request: current ? `/api/search?${writeSearch(query)}&list=1` : undefined,
    total: listed(answer) - (cards.length - here.length),
  });
  return (
    <div {...list} onClickCapture={trail}>
      <CardList cards={fitting} selling={selling} />
      {near.length ? <><CloseHeading /><CardList cards={near} selling={selling} /></> : null}
      {others.length ? <><OthersHeading beside={others.some(({ match }) => match?.some(({ key, result }) => key === "area" && result === "misses"))} /><CardList cards={others} selling={selling} /></> : null}
    </div>
  );
}

const CloseHeading = () => <div className={styles.section}><h2>Close matches</h2><p className="soft">Each of them misses by one thing.</p></div>;

/** `beside`: some of them only want a place next to the home's. */
function OthersHeading({ beside }: { beside: boolean }) {
  const { area } = useSearch();
  const place = area ? areaInText({ name: placeName(area), type: area.type }) : `this area${beside ? " or one close by" : ""}`;
  return <div className={styles.section}><h2>Buyers who want {place}</h2><p className="soft">Each card says what doesn&apos;t fit.</p></div>;
}

function CardList({ cards, selling }: { cards: BuyerCardFacts[]; selling: boolean }) {
  const { area, home } = useSearch();
  const pointed = usePointed("pin");
  if (!cards.length) return null;
  return (
    <ul className={styles.cards}>
      {cards.map((card) => (
        <li
          data-id={card.id}
          data-marked={pointed && card.wishes.areas.some(({ slug }) => pointed.includes(slug)) ? "" : undefined}
          key={card.id}
          {...pointing(card.wishes.areas)}
        >
          <Card asked={area} card={card} href={`/buyers/${card.id}${home ? `?home=${home.id}` : ""}`} selling={selling} />
        </li>
      ))}
    </ul>
  );
}

/** While somebody points at a card, the map shows where that buyer looks. */
const pointing = (areas: { slug: string }[]) => {
  const on = () => pointAt({ by: "card", places: areas.map(({ slug }) => slug) });
  const off = () => pointAt(null);
  return { onBlur: off, onFocus: on, onPointerEnter: on, onPointerLeave: off };
};

/** `href`: for guests, the page's own address. */
function Previews({ answer, href }: { answer: SearchAnswer; href?: string }) {
  const { area, home, step } = useSearch();
  const pointed = usePointed("pin");
  /** Whose card a seller pressed who may not open it yet. */
  const [asked, setAsked] = useState<string | null>(null);
  const previews = answer.previews!;
  const show = (some: typeof previews) => (
    <ul className={styles.cards}>
      {some.map((preview, index) => (
        // They have no id, and a new answer replaces them all.
        <li data-marked={pointed && preview.wishes.areas.some(({ slug }) => pointed.includes(slug)) ? "" : undefined} key={index} {...pointing(preview.wishes.areas)}>
          <PreviewCard asked={area} href={href} onAsk={step ? () => setAsked(firstName(preview.person)) : undefined} preview={preview} />
        </li>
      ))}
    </ul>
  );
  const [fitting, near, others] = partsOf(previews, answer);
  // A guest's few cards stand together, unless nobody fits.
  const few = href && !others.length;
  return (
    <>
      {show(few ? previews : fitting)}
      {near.length && !few ? <><CloseHeading />{show(near)}</> : null}
      {others.length ? <><OthersHeading beside={home !== null} />{show(others)}</> : null}
      {step && asked ? <StepDialog name={asked} onClose={() => setAsked(null)} step={step} /> : null}
    </>
  );
}

function Pager({ answer: { close, page, total }, onTurn }: { answer: SearchAnswer; onTurn: (page: number) => void }) {
  const last = Math.ceil((total + close) / SEARCH_PAGE);
  if (last < 2) return null;
  return (
    <nav aria-label="Pages" className={styles.pager}>
      <button className="button secondary" disabled={page === 1} onClick={() => onTurn(page - 1)} type="button">Previous</button>
      <span>{rangeText({ close, page, total })}</span>
      <button className="button secondary" disabled={page === last} onClick={() => onTurn(page + 1)} type="button">Next</button>
    </nav>
  );
}

/** "25 to 48 of 312", "25 to 30 of 30, and 6 close matches", "Close matches 1 to 6 of 6" */
function rangeText({ close, page, total }: Pick<SearchAnswer, "close" | "page" | "total">) {
  const first = (page - 1) * SEARCH_PAGE + 1;
  const last = Math.min(page * SEARCH_PAGE, total + close);
  const range = (from: number, to: number, of: number) => `${number(from)} to ${number(to)} of ${number(of)}`;
  if (first > total) return `Close matches ${range(first - total, last - total, close)}`;
  return last > total ? `${range(first, total, total)}, and ${number(last - total)} close` : range(first, last, total);
}

/** Under a guest's few buyers: how many there are, and the way in. */
export function Join({ answer: { all, fits }, href }: { answer: SearchAnswer; href: string }) {
  const { current } = useSearch();
  return (
    <section className={styles.join}>
      <h2>{!fits ? "Selling a home?" : current && all > fits ? `Showing ${number(fits)} of ${number(all)} buyers` : "See who they are"}</h2>
      <p className="soft">We check every seller before they see whole profiles and invite buyers.</p>
      <div>
        <SignUpLink className="button secondary" href={href} role="seller">Sign up to sell</SignUpLink>
        <SignUpLink className="link alone" href={href} role="buyer">Looking for a home?</SignUpLink>
      </div>
    </section>
  );
}

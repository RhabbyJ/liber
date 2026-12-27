"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { stepNow } from "../../lib/history-step";
import { rememberTrail } from "../../lib/search-trail";
import { currentPerson, onPersonChange, PERSON_HEADER } from "../../lib/whose-tab";
import { useRefocus } from "../saved/use-refocus";
import { BuyerCard } from "../search/buyer-card";
import { useInOverlay } from "../ui/overlay";
import { PictureCredit } from "./area-picture";
import { useCurrentPage } from "./current-page";
import { useAway } from "./marks";
import styles from "./similar.module.css";
import { placeName } from "./words";

/** So long an answer is good while somebody scrolls up and down again. */
const FRESH = 60_000;
/** So far below the screen the end of the page may be when the cards are read. */
const SOON = "0px 0px 400px";

type Answer = { buyers: BuyerCardFacts[]; homeId?: string };
/** What this tab read, by address: Back finds the same cards in the same place. */
const answers = new Map<string, Answer>();
/** The card somebody opened, by the step of the history they were on. */
const opened = new Map<string, string>();
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

function keep(address: string, answer: Answer) {
  answers.set(address, answer);
  publish();
}

onPersonChange(() => {
  answers.clear();
  opened.clear();
  publish();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const addressOf = (path: string, homeId?: string) => `/buyers/${path}${homeId ? `?home=${homeId}` : ""}`;

/**
 * Up to four others who look for the same, for the end of a buyer's page. With nobody there is nothing, not even a
 * heading. Opened over another page, one of them is a step further in the same place, and Back leads here again.
 */
export function SimilarBuyers() {
  const { home, page: { buyer, selling } } = useCurrentPage();
  const homeId = home?.facts.id;
  const { near, ref: end } = useNearEnd();
  const answer = useSimilar(buyer.id, homeId, near);
  const isAway = useAway();
  const cards = useMemo(() => answer?.buyers.filter(({ changedAt, id }) => !isAway(id, changedAt)) ?? [], [answer, isAway]);
  const ids = useMemo(() => cards.map(({ id }) => id), [cards]);
  const { list } = useRefocus<HTMLUListElement>(ids);
  const inOverlay = useInOverlay();
  const [place] = buyer.wishes.areas;

  // Back from one of them: the keyboard goes on at their card.
  useLayoutEffect(() => {
    const here = `${stepNow()} ${buyer.id}`;
    const id = inOverlay && opened.get(here);
    opened.delete(here);
    if (id) list.ref.current?.querySelector<HTMLElement>(`[data-id="${id}"] a`)?.focus({ preventScroll: true });
  }, [buyer.id, inOverlay, list.ref]);

  function leave({ target }: MouseEvent) {
    const id = target instanceof Element && target.closest("a") ? target.closest<HTMLElement>("[data-id]")?.dataset.id : null;
    if (!id) return;
    rememberTrail({ href: addressOf(buyer.id, homeId), ids, label: buyer.person.name });
    if (stepNow()) opened.set(`${stepNow()} ${buyer.id}`, id);
  }

  return (
    <>
      {cards.length ? (
        <section className={styles.similar}>
          <h2>Similar buyers</h2>
          <ul {...list} className={styles.cards} onClickCapture={leave}>
            {cards.map((card) => <li data-id={card.id} key={card.id}><BuyerCard card={card} href={addressOf(card.id, answer?.homeId)} selling={selling} /></li>)}
          </ul>
          {place ? <Link className={`link ${styles.all}`} href={`/?area=${place.slug}`}>All {placeName(place.name)} buyers</Link> : null}
          <PictureCredit />
        </section>
      ) : null}
      <div ref={end} />
    </>
  );
}

/** Whether the end of the page is on the screen, or nearly. */
function useNearEnd() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const end = ref.current;
    if (!end) return;
    const watcher = new IntersectionObserver((seen) => setNear(seen.at(-1)?.isIntersecting ?? false), { root: end.closest(".overlay-body"), rootMargin: SOON });
    watcher.observe(end);
    return () => watcher.disconnect();
  }, []);
  return { near, ref };
}

/**
 * Read by the browser, and only for somebody who gets to the end: everybody who is shown counts for the day, and the
 * next and the previous buyer are loaded ahead as whole pages. An answer is kept, also when the end is out of sight
 * again by then. With another home the cards of the last one stay until the new ones are there.
 */
function useSimilar(buyerId: string, homeId: string | undefined, near: boolean) {
  const address = addressOf(`${buyerId}/similar`, homeId);
  const answer = useSyncExternalStore(subscribe, () => answers.get(address), () => undefined);
  const [last, setLast] = useState(answer);
  if (answer && answer !== last) setLast(answer);
  const read = useRef({ address: "", at: 0 });

  useEffect(() => {
    if (!near || (read.current.address === address && Date.now() - read.current.at < FRESH)) return;
    const mine = { address, at: Date.now() };
    read.current = mine;
    // "manual": whoever was logged out meanwhile would get the login page, and learns it from the next thing they do.
    fetch(address, { cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() }, redirect: "manual" }).then(async (response) => {
      if (!response.ok) throw new Error(`Similar buyers: ${response.status}`);
      const { buyers } = await response.json() as { buyers: BuyerCardFacts[] };
      keep(address, { buyers, homeId });
    }).catch(() => {
      // The page is complete without them. The next time somebody gets to the end is another try.
      if (read.current === mine) read.current = { address: "", at: 0 };
    });
  }, [address, homeId, near]);

  return answer ?? last;
}

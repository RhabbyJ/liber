"use client";

import { SEARCH_PAGE, writeSearch, type SearchQuery } from "@liber/validators";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { countOf, number } from "../../lib/format";
import { areasText } from "../../lib/home-text";
import { placeNames, type ShownPin } from "../../lib/map-pins";
import { firstName } from "../../lib/person";
import { SHOWN_A_DAY, type SearchAnswer } from "../../lib/search-answer";
import { rememberTrail } from "../../lib/search-trail";
import { BuyerLine } from "../buyer/buyer-line";
import { useAway } from "../buyer/marks";
import { activeText } from "../buyer/words";
import { Icon } from "../icon";
import { ask } from "../search/answers";
import { useCloseOnBack } from "../search/filter-menu";
import { PreviewLine } from "../search/preview-card";
import { useSearch } from "../search/search-context";
import { SignUpLink } from "../search/sign-up-link";
import { StepDialog } from "../search/step-dialog";
import type { Viewer } from "../search/use-answers";
import { Skeleton } from "../ui/feedback";
import { useSoftLeave } from "../ui/leave";
import { PanelLink } from "../ui/panel-link";
import type { MapView } from "./map-view";
import styles from "./pin-panel.module.css";
import { useSheet } from "./use-sheet";

/** Everybody who wants the place of a pin, or one of its places, beside it: whatever part of the map or the list is shown. */
export function PinPanel({ href, names, onClose, onCloser, pin, places, query, search, view, viewer }: {
  /** Where a buyer's page comes back to. */
  href: string;
  /** What its places are called. */
  names: string[];
  onClose: (returnFocus: boolean) => void;
  /** Shows where its places are; left out when it stands for its own only. */
  onCloser?: () => void;
  pin: ShownPin;
  /** All it stands for at this zoom. */
  places: string[];
  query: SearchQuery;
  /** Searches its place; left out when that is the chosen one, or when the pin stands for several. */
  search?: { name: string; start: () => void };
  view: MapView;
  viewer: Viewer;
}) {
  const router = useRouter();
  const { step } = useSearch();
  /** Whose line a seller pressed who may not open it yet. */
  const [asked, setAsked] = useState<string | null>(null);
  const { full, id } = viewer;
  const guest = id === null;
  const panel = useRef<HTMLDivElement>(null);
  /** From one pin to the next it stands there at once. */
  const [isNext] = useState(() => document.querySelector("[data-pin-panel]:not([data-leaving])") !== null);
  useSoftLeave(panel, { inPlace: true });
  const body = useRef<HTMLDivElement>(null);
  const at = places.join();
  const [asks, setAsks] = useState({ page: 1, query, round: 0 });
  if (asks.query !== query) setAsks({ page: 1, query, round: 0 });
  const [found, setFound] = useState<{ answer: SearchAnswer; query: SearchQuery } | null>(null);
  const [came, setCame] = useState<{ asks: typeof asks; failed: string | null } | null>(null);
  const busy = !guest && came?.asks !== asks;
  const failed = busy ? null : came?.failed;

  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  useSheet(panel, onClose);
  useCloseOnBack(() => onClose(false));
  useEffect(() => view.track(panel.current!, pin.at, true), [pin.at, view]);
  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    void ask({ ...asks.query, page: asks.page }, { at: at.split(","), signal: controller.signal, viewer: { full, id } }).then((result) => {
      if (controller.signal.aborted) return;
      if (!result) return router.refresh();
      setCame({ asks, failed: result.ok ? null : result.message });
      if (result.ok) setFound({ answer: result.answer, query: asks.query });
    });
    return () => controller.abort();
  }, [asks, at, full, guest, id, router]);

  const answer = found?.answer;
  const page = answer?.page;
  // Whoever turned the page reads on from the top.
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [page]);
  const isAway = useAway();
  const cards = answer?.cards?.filter(({ changedAt, id }) => !isAway(id, changedAt));
  const gone = answer?.cards && cards ? answer.cards.length - cards.length : 0;
  const turn = (by: number) => { panel.current?.focus({ preventScroll: true }); setAsks({ ...asks, page: answer!.page + by }); };
  const name = placeNames(names);
  return (
    <div aria-label={`Buyers who want ${name}`} className={styles.panel} data-next={isNext ? "" : undefined} data-pin-panel="" ref={panel} role="dialog" tabIndex={-1}>
      <div className={styles.head}>
        <div><strong>{name}</strong><span className="meta">{countOf(answer && found.query === query ? answer.total - gone : pin.count, "buyer")}</span></div>
        <button aria-label="Close" className="icon-button" onClick={() => onClose(true)} type="button"><Icon name="close" size={20} /></button>
      </div>
      {guest ? (
        <div className={styles.words}>
          <p className="soft">Sign up to see who they are.</p>
          <SignUpLink className="button secondary" href={href} role="seller">Sign up to sell</SignUpLink>
        </div>
      ) : (
        <div aria-busy={busy} className={styles.body} ref={body}>
          {failed ? (
            <div className={styles.words}><p className="soft">{failed}</p><button className="button secondary sm" onClick={() => setAsks({ ...asks, round: asks.round + 1 })} type="button">Try again</button></div>
          ) : !answer ? (
            <div className={styles.waiting}>{Array.from({ length: Math.min(pin.count, 4) }, (_, index) => <Skeleton height={full ? 98 : 60} key={index} />)}</div>
          ) : (
            <ul
              className={styles.rows}
              onClickCapture={cards && (() => rememberTrail({
                before: (answer.page - 1) * SEARCH_PAGE, href, ids: cards.map(({ id }) => id), label: "Map", request: `/api/search?${[writeSearch(query), `at=${at}`].filter(Boolean).join("&")}`,
                total: answer.total - gone,
              }))}
            >
              {cards?.map((card) => (
                <li data-id={card.id} key={card.id}>
                  <PanelLink className="row-link" href={`/buyers/${card.id}${query.home ? `?home=${query.home}` : ""}`}>
                    <BuyerLine buyer={card} size={36}>
                      {/* When the pin stands for several places each line says which. */}
                      <span className="meta">{onCloser ? areasText(card.wishes.areas, card.wishes.areas.find(({ slug }) => places.includes(slug))?.slug) : activeText(card.activeAt)}</span>
                    </BuyerLine>
                  </PanelLink>
                </li>
              )) ?? answer.previews!.map((preview, index) => (
                <li key={index}>{step ? <button aria-haspopup="dialog" className="row-link" onClick={() => setAsked(firstName(preview.person))} type="button"><PreviewLine preview={preview} /></button> : <PreviewLine preview={preview} />}</li>
              ))}
            </ul>
          )}
          {answer?.spent && !failed ? <p className={`soft ${styles.words}`}>You&apos;ve seen {SHOWN_A_DAY} buyers today. More tomorrow.</p> : null}
          {answer && answer.total > SEARCH_PAGE ? (
            <div className={styles.pages}>
              <button aria-label="Previous buyers" className="icon-button" disabled={answer.page === 1} onClick={() => turn(-1)} type="button"><Icon name="chevron-left" size={20} /></button>
              <span className="meta">{number((answer.page - 1) * SEARCH_PAGE + 1)} to {number(Math.min(answer.page * SEARCH_PAGE, answer.total))} of {number(answer.total)}</span>
              <button aria-label="Next buyers" className="icon-button" disabled={answer.page * SEARCH_PAGE >= answer.total} onClick={() => turn(1)} type="button"><Icon name="chevron-right" size={20} /></button>
            </div>
          ) : null}
        </div>
      )}
      {step && asked ? <StepDialog name={asked} onClose={() => setAsked(null)} step={step} /> : null}
      {guest ? null : search ? <button className={`button ghost sm ${styles.foot}`} onClick={search.start} type="button">Search {search.name}</button>
        : onCloser ? <button className={`button ghost sm ${styles.foot}`} onClick={onCloser} type="button">Zoom in</button> : null}
    </div>
  );
}

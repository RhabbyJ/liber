import { readSearch, type SearchQuery } from "@liber/validators";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Pin } from "../../lib/map-pins";
import type { SearchResult } from "../../lib/search-answer";
import { useRecounted } from "../buyer/marks";
import { answerKey, arePinsFresh, ask, barsKey, isAnswerFresh, keep, keptAnswer, keptPins, outdate, ownerOf, pinsKey, subscribe } from "./answers";

/** What the server found when it made the page, and for which search. */
export type FirstAnswer = { result: SearchResult; text: string };
export type Viewer = {
  /** Sees whole buyers: an approved seller or an admin. */
  full: boolean;
  /** Null for guests. */
  id: string | null;
};

/** When a page came from the server. Going back shows the old one again, which may be long out of date by then. */
const cameAt = new WeakMap<FirstAnswer, number>();
const NO_PINS: Pin[] = [];
/** So long the numbers of the last search may stand, dimmed, while the next ones are on their way. */
const FADING_MS = 800;

/**
 * The answer to a search. The last good one stays until the next is there, only the newest counts, and an old one is
 * asked for again while it is shown.
 */
export function useAnswers({ first, here, query, viewer }: { first: FirstAnswer; here: boolean; query: SearchQuery; viewer: Viewer }) {
  const router = useRouter();
  const who = ownerOf(viewer);
  const [key, placeKey] = [answerKey(who, query), pinsKey(who, query)];
  const firstQuery = useMemo(() => readSearch(first.text).query, [first.text]);
  const sent = first.result.ok ? first.result.answer : null;

  const answer = useSyncExternalStore(subscribe, () => keptAnswer(key), () => undefined) ?? (key === answerKey(who, firstQuery) ? sent : null);
  const pins = useSyncExternalStore(subscribe, () => keptPins(placeKey), () => undefined) ?? (placeKey === pinsKey(who, firstQuery) ? sent?.pins : null);
  const start = { answer: sent, bars: barsKey(firstQuery), pins: sent?.pins ?? NO_PINS, who };
  const [last, setLast] = useState(start);
  if (last.who !== who) setLast(start); // nothing of whoever was logged in before
  else if ((answer && answer !== last.answer) || (pins && pins !== last.pins)) {
    setLast({ answer: answer ?? last.answer, bars: answer ? barsKey(query) : last.bars, pins: pins ?? last.pins, who });
  }
  const [trouble, setTrouble] = useState(first.result.ok ? null : { key: answerKey(who, firstQuery), message: first.result.message });
  const [madeFrom, setMadeFrom] = useState(first);
  if (first !== madeFrom) {
    setMadeFrom(first);
    if (sent) setTrouble(null);
  }
  const [round, setRound] = useState(0);
  // The list leaves out who was hidden or blocked at once. The numbers, and whoever was brought back, come from the server
  // as soon as it knows.
  const recounted = useRecounted();

  useEffect(() => {
    if (!sent) return;
    const at = cameAt.get(first) ?? Date.now();
    // Made just now, maybe because a home was changed or somebody invited on another page: that counts for every search.
    if (!cameAt.has(first)) outdate(at - 1);
    cameAt.set(first, at);
    keep(who, firstQuery, sent, at);
  }, [first, firstQuery, sent, who]);

  useEffect(() => {
    if (!here || (isAnswerFresh(key) && arePinsFresh(placeKey))) return;
    const controller = new AbortController();
    void ask(query, { signal: controller.signal, viewer, withPins: !arePinsFresh(placeKey) }).then((result) => {
      if (controller.signal.aborted) return;
      if (!result) return router.refresh();
      if (!result.ok) return setTrouble({ key, message: result.message });
      setTrouble(null);
      keep(who, query, result.answer);
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds the whole search
  }, [here, key, recounted, round]);

  // Whoever looks at a buyer may save, invite or block them there, so everything is counted again afterwards.
  useEffect(() => { if (!here) outdate(); }, [here]);
  // Whoever comes back to this tab sees who is there now, not who was there hours ago.
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") setRound((count) => count + 1); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  const again = useCallback(() => { setTrouble(null); setRound((count) => count + 1); }, []);
  const failed = trouble?.key === key ? trouble.message : null;
  const waiting = !answer && !failed;
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), FADING_MS);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [waiting]);
  useEffect(() => {
    if (!failed) return;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [again, failed]);

  return {
    again, answer: last.answer, bars: last.bars === barsKey(query), current: Boolean(answer), currentPins: Boolean(pins), failed,
    fading: waiting && !isSlow && last.answer !== null, pins: last.pins, waiting,
  };
}

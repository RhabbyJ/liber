import { startTransition, useCallback, useEffect, useRef, useState } from "react";

/** Counts the links that were pressed. Their page can take longer than an answer that is on its way already. */
let linksPressed = 0;
if (typeof window !== "undefined") {
  // Next.js has taken the press over by then, except for what opens in another tab or window.
  window.addEventListener("click", ({ defaultPrevented, target }) => {
    if (defaultPrevented && target instanceof Element && target.closest("a[href]")) linksPressed += 1;
  });
}

/** What to do at the end, for example `() => router.push(…)`. */
type Last = () => void;

/** Everything that is under way, each with a way to wait for one more answer. */
const underWay = new Set<() => void>();

/** Something was pressed, and what comes with its answer is not on the screen yet. */
export const isSending = () => underWay.size > 0;

/**
 * An action goes out now. What is under way joins the transition in which Next.js waits for the answer, so React ends it
 * together with the page that comes along, and not before. That can be some time after the press: a draft is saved first, for example.
 */
export const joinAnswer = () => startTransition(() => { for (const join of underWay) join(); });

/**
 * For something that is sent to the server: whether it is under way, and how to start it. Like `useTransition`, but one can
 * go to another page meanwhile. React holds back every change of the page until an asynchronous transition is over, so on a
 * slow connection links and Back would seem dead.
 *
 *   const [pending, send] = useSending();
 *   send(async (isHere) => {
 *     const result = await call(…);                    // `pending` ends together with the page that comes with it
 *     if (!result.ok && !isHere()) toastRefusal(result);  // whoever has gone would think that it worked
 *     …
 *     return () => router.push(…);                     // busy until the other page is there
 *   });
 *
 * What is given back is left out for somebody who has gone elsewhere in the meantime: nobody is fetched back.
 */
export function useSending() {
  /** How many answers it waits for. Not just yes or no: React drops a change that changes nothing before it could join anything. */
  const [answers, setAnswers] = useState(0);
  const pending = answers > 0;
  const [, fail] = useState<never>();
  const [join] = useState(() => () => setAnswers((now) => now && now + 1));
  const isShown = useRef(false);
  useEffect(() => { isShown.current = true; return () => { isShown.current = false; underWay.delete(join); }; }, [join]);
  useEffect(() => { if (!pending) underWay.delete(join); }, [join, pending]);

  const send = useCallback((run: (isHere: () => boolean) => Promise<Last | void>) => {
    const [page, links] = [location.pathname, linksPressed];
    const isHere = () => isShown.current && location.pathname === page && linksPressed === links;
    setAnswers(1);
    if (isShown.current) underWay.add(join); // an "Undo" can be pressed on another page
    run(isHere).then((last) => startTransition(() => {
      setAnswers(0);
      if (last && isHere()) last();
    }), (error: unknown) => {
      // Thrown while drawing, where Next.js waits for it: an action that leads to another page ends this way.
      startTransition(() => fail(() => { throw error; }));
    });
  }, [join]);
  return [pending, send] as const;
}

/** Whether something has been under way for so long that nobody has to wait for it any more. */
export function useSlow(pending: boolean) {
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 10_000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [pending]);
  return isSlow;
}

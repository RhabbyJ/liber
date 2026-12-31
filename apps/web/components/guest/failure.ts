import { useCallback, useEffect, useRef, useTransition } from "react";
import { useOnline } from "../../lib/online";

/** What server/core/errors.ts puts on an outage. Next.js hands nothing else of a server error to the browser. */
const OUTAGE = "LIBER_UNAVAILABLE";

/** What React, Next.js and the browsers call an answer that ended in the middle, or a script that did not arrive. */
const BROKE_OFF = /^Connection closed|unexpectedly closed|network error|Load failed|input stream|^Failed to load chunk/i;

type Failure = {
  /** Finds this failure in the log. */
  reference?: string;
  text: string;
  title: string;
  /** Nobody planned for this one, so it helps to hear of it. */
  unexpected?: boolean;
};

/** What to say about a page that failed. Anything can be thrown, and its message is for the log, never for the page. */
export function explain(error: unknown, isOnline = true): Failure {
  if (!isOnline) return { text: "This page comes back as soon as you're connected.", title: "You're offline" };
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;
  if (digest === OUTAGE) return { text: "This is on our side. Try again in a minute.", title: "LiberDoor can't be reached right now" };
  if (error instanceof Error && !digest && BROKE_OFF.test(error.message)) return { text: "The connection broke off. Try again.", title: "This page didn't load completely" };
  return { reference: digest, text: "This is on our side.", title: "Something went wrong", unexpected: true };
}

/** Another try: by hand, or by itself for somebody who was offline and is back. */
export function useAnotherTry(error: unknown, retry: () => void) {
  const [isTrying, startTry] = useTransition();
  const isOnline = useOnline();
  const wasOffline = useRef(false);

  // React asks only once for a script that belongs to a part which is fetched later (next/dynamic). Only a new page asks again.
  const isLost = error instanceof Error && error.name === "ChunkLoadError";
  const again = useCallback(() => { if (isLost) location.reload(); else startTry(() => retry()); }, [isLost, retry]);

  useEffect(() => {
    if (isOnline && wasOffline.current) again();
    wasOffline.current = !isOnline;
  }, [again, isOnline]);

  return { again, isOnline, isTrying };
}

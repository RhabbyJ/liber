import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCovered } from "../components/ui/overlay";
import { isSending } from "../components/ui/sending";
import { clockNow } from "../components/ui/time";
import { liveConnected, onLiveHint, type LiveHint } from "./live";
import { typedHere } from "./typed";
import { currentPerson, PERSON_HEADER } from "./whose-tab";

/** Without the live connection the page is read again this often. */
const EVERY = 30_000;
/** Not everything is announced: a buyer whom a seller looks at can change their profile. After so long it is worth a look. */
const LONG_AGO = 60_000;
/** So new a page has whatever happened before the live connection was there. */
const JUST_READ = 5_000;
/** Until it is asked once more whether somebody is still logged in, when nobody answered. */
const ASK_AGAIN = 10_000;
/** What was on the screen already, by the time the server read it. */
const shown = new Set<string>();

/** After a session has ended, reading a page again leads to the login. So next to something typed the session is asked for first. Null without an answer. */
async function mayRead() {
  if (!typedHere()) return true;
  const answer = await fetch("/api/notifications", { cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() } }).catch(() => null);
  return answer && answer.status < 500 ? answer.ok : null;
}

/**
 * Keeps a page that somebody else can change current. The page is read again when a live hint is about it (`matters`
 * picks them, all of them without it) or got lost, when a time is up (`until`), now and then while the live connection
 * is missing, and when it is shown some time after it was read: Back brings it out of the router's memory as it was
 * left, what lay over it has closed, it was loaded ahead and waited, or somebody comes back to this window. `asOf` is when
 * the server read it.
 *
 * Nothing typed is lost by it. While another page lies over it, it rests. After Back to an overlay Next.js (16.4) no longer
 * knows which page is below, and router.refresh() would load the whole site anew. For the same reason a page that can be an
 * overlay itself gives `read`, which reads the part that changes on its own.
 */
export function useFreshPage({ asOf, matters, read, until }: { asOf: string; matters?: (hint: LiveHint) => boolean; read?: () => void; until?: string | null }) {
  const router = useRouter();
  const covered = useCovered();
  const isOld = useRef<boolean | null>(null);
  const readAt = useRef(0);
  const latest = useRef({ matters, read });
  useEffect(() => { latest.current = { matters, read }; });
  /** It lies below another page, or is gone. */
  const rests = useRef(covered);
  useEffect(() => {
    rests.current = covered;
    return () => { rests.current = true; };
  }, [covered]);
  const [again] = useState(() => async function readAgain() {
    const may = await mayRead();
    if (rests.current) return;
    if (may === null) setTimeout(readAgain, ASK_AGAIN);
    else if (may && latest.current.read) latest.current.read();
    else if (may) router.refresh();
  });

  useEffect(() => {
    isOld.current ??= shown.has(asOf) || Date.now() - Date.parse(asOf) > EVERY;
    shown.add(asOf);
    readAt.current = Date.now();
  }, [asOf]);

  useEffect(() => {
    if (covered) { isOld.current = true; return; }
    let soon: ReturnType<typeof setTimeout> | undefined;
    // One event brings several hints: a letter, its line in the conversation and its notification for example.
    const refresh = (after = 250, patience = 40) => {
      clearTimeout(soon);
      soon = setTimeout(() => {
        // What somebody has just pressed brings the page along. Read once more before that is here, both would be shown only
        // after the second answer.
        if (patience && isSending()) { refresh(250, patience - 1); return; }
        isOld.current = false;
        readAt.current = Date.now();
        again();
      }, after);
    };
    // Not at once: an overlay that Back brings along with the page is known a moment later.
    if (isOld.current) refresh(0);
    const catchUp = () => { if (document.visibilityState === "visible" && !liveConnected()) refresh(); };
    const comeBack = () => {
      const enough = liveConnected() ? LONG_AGO : JUST_READ;
      if (document.visibilityState === "visible" && Date.now() - readAt.current > enough) refresh();
    };
    const concerns = (hint: LiveHint) => {
      if (hint.kind === "missed") return true;
      if (hint.kind === "connected") return Date.now() - readAt.current > JUST_READ;
      if (hint.kind === "lost") return false;
      return latest.current.matters?.(hint) ?? true;
    };
    const stop = onLiveHint((hint) => { if (concerns(hint)) refresh(); });
    const slowly = setInterval(catchUp, EVERY);
    window.addEventListener("focus", comeBack);
    document.addEventListener("visibilitychange", comeBack);
    return () => {
      stop();
      clearTimeout(soon);
      clearInterval(slowly);
      window.removeEventListener("focus", comeBack);
      document.removeEventListener("visibilitychange", comeBack);
    };
  }, [again, covered]);

  useEffect(() => {
    const left = until ? Date.parse(until) - clockNow() : 0;
    if (covered || left <= 0) return;
    const over = setTimeout(again, left + 1_000);
    return () => clearTimeout(over);
  }, [again, covered, until]);
}

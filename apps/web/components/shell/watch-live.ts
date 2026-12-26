import { deadline } from "../../lib/deadline";
import { whenIdle } from "../../lib/idle";
import { currentLive, hasNews, liveConnected, onRefreshLive, parseLive, publishLive, sendLiveHint, setLiveConnected, type Live } from "../../lib/live";
import { connectRealtime } from "../../lib/realtime";
import { onOtherTab, PERSON_HEADER } from "../../lib/whose-tab";
import { createRecoveryPolling } from "../messaging/recovery-polling";
import { setClock } from "../ui/time";

/** Without the live connection the counts are read again this often; with it, only as a safety net. */
const POLL_MS = 10_000;
const CONNECTED_POLL_MS = 60_000;
/** Longer than it takes to read the counts after a hint. */
const HINT_MS = 10_000;
/** What happened so shortly before the counts were read may not be in them, and is asked for again. */
const OVERLAP_MS = 10_000;

/**
 * Keeps the counts of `userId` current and passes on what the live connection tells, until `stop()`. `receive()` takes
 * counts that came along with a page. When the session has ended, or somebody else has logged in in another tab, it says so
 * once (`onEnd`) and is quiet. Whenever somebody comes back to this window it then looks whether `userId` is there again.
 */
export function watchLive({ onBack, onEnd, onNews, userId }: {
  onBack: () => void;
  onEnd: (why: "logged-out" | "somebody-else") => void;
  onNews: (before: Live, after: Live) => void;
  userId: string;
}) {
  const leaving = new AbortController();
  let ended = false;
  let seeded = false;
  let hintedAt = 0;

  function receive(next: Live) {
    // What was read earlier can arrive later.
    if (leaving.signal.aborted || ended || next.at < currentLive().at) return;
    setClock(next.at);
    if (seeded) onNews(currentLive(), next);
    seeded = true;
    publishLive(next);
  }

  const ask = () => fetch(`/api/notifications${chatInFront()}`, {
    cache: "no-store", credentials: "same-origin", headers: { [PERSON_HEADER]: userId }, signal: deadline(10_000, leaving.signal),
  });

  async function read() {
    const response = await ask();
    if (leaving.signal.aborted) return false;
    if (response.status === 401 || response.status === 409) {
      end(response.status === 401 ? "logged-out" : "somebody-else");
      return false;
    }
    const next = response.ok ? parseLive(await response.json()) : null;
    if (leaving.signal.aborted || !next) return false;
    // The live service loses what happens while it reconnects to the database, and tells nobody.
    const missed = seeded && Date.now() - hintedAt > HINT_MS && hasNews(currentLive(), next);
    receive(next);
    if (missed) sendLiveHint({ kind: "missed" });
    return true;
  }

  const polling = createRecoveryPolling({
    canRefresh: () => navigator.onLine && (document.visibilityState === "visible" || liveConnected()),
    intervalMs: () => (liveConnected() ? CONNECTED_POLL_MS : POLL_MS),
    refresh: read,
  });

  let asking = false;
  async function lookAgain() {
    if (asking) return;
    asking = true;
    const answer = await ask().catch(() => null);
    asking = false;
    if (leaving.signal.aborted) return;
    if (answer?.ok) onBack();
    else if (answer?.status === 409) onEnd("somebody-else");
  }
  const refresh = () => { if (ended) void lookAgain(); else polling.recover(); };

  let disconnect = () => {};
  let hasBegun = false;
  let later: ReturnType<typeof setTimeout> | undefined;
  function connect() {
    disconnect = connectRealtime({
      onHint(hint) {
        hintedAt = Date.now();
        refresh();
        sendLiveHint(hint);
      },
      onStatus(status) {
        const was = liveConnected();
        const is = status === "connected";
        setLiveConnected(is);
        hasBegun ||= is;
        if (is && !was) {
          // Whatever happened while the connection was away.
          refresh();
          sendLiveHint({ kind: "connected" });
        } else if (was && !is) {
          polling.replan();
          sendLiveHint({ kind: "lost" });
        }
        // The library tries again by itself, but only what has once begun.
        clearTimeout(later);
        if (!is && !hasBegun) later = setTimeout(() => { disconnect(); connect(); }, 60_000);
      },
      since: (currentLive().at || Date.now()) - OVERLAP_MS,
      userId,
    });
  }
  const callOff = whenIdle(connect, 3_000);
  function hangUp() {
    callOff();
    clearTimeout(later);
    disconnect();
    polling.dispose();
    publishLive(null);
  }

  function end(why: "logged-out" | "somebody-else") {
    ended = true;
    // liveConnected() stays as it is: the open page would begin to ask by itself, and only be refused.
    hangUp();
    onEnd(why);
  }

  let lookedAt = 0;
  /** Coming back to a tab is told twice, by the document and by the window. */
  const onLook = () => {
    if (document.visibilityState !== "visible" || Date.now() - lookedAt < 1_000) return;
    lookedAt = Date.now();
    refresh();
  };
  const stopHearing = onOtherTab((person) => { if (ended || person !== userId) refresh(); });
  onRefreshLive(refresh);
  window.addEventListener("focus", onLook);
  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", onLook);

  return {
    receive,
    stop() {
      leaving.abort();
      hangUp();
      setLiveConnected(false);
      stopHearing();
      onRefreshLive(null);
      window.removeEventListener("focus", onLook);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onLook);
    },
  };
}

/** The open chat, while somebody is looking at it. Without this "Messages" would flash with every message that arrives there. */
function chatInFront() {
  const chat = document.visibilityState === "visible" && document.hasFocus() && /^\/messages\/([\da-f-]{36})$/.exec(location.pathname)?.[1];
  return chat ? `?chat=${chat}` : "";
}

import { leaveOutSecondHalves } from "./lib/second-click";
import { mendTranslatedPages } from "./lib/translated-page";

// Before anything else listens.
leaveOutSecondHalves(window);
mendTranslatedPages();

// Next.js holds back a server action that found no connection and sends it by itself later, hours later if need be. It
// leaves an aborted one alone, and then the page says at once that nothing was sent (answerOf() in components/ui/call.ts).
// It also sends one action after the other, so one that never gets an answer is given up: the next would wait behind it.
const ANSWER_WITHIN_MS = 30_000;
const send = window.fetch;
window.fetch = (input, init) => {
  const isAction = init?.method === "POST" && new Headers(init.headers).has("next-action");
  return isAction ? send(input, { ...init, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) }).catch((error: unknown) => {
    throw error instanceof TypeError ? new DOMException("No answer.", "AbortError") : error;
  }) : send(input, init);
};

// A plain link to a place on the page ("Skip to content") makes a step in the browser's history that Next.js knows nothing
// of: Back to it would change the address, and leave the dialog or the page that stands there. The browser tells of the
// new step at once, and noted here it is one like any other. <Link> would do so by itself, but leaves the keyboard behind.
window.addEventListener("popstate", ({ state }) => { if (!state) history.replaceState(null, "", location.href); });

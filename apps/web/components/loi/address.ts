import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";

// Writing stands under addresses of its own on top of the letter: `?edit`, and `?step=` for each question of a first letter
// and for the look over all of it at the end (CHECK).
// So the browser's Back leads through it, and a reload stays where one was. They are read from the browser itself, because
// the router only follows once it has asked the server.

export const CHECK = "check";
const stepOf = (search: string) => new URLSearchParams(search).get("step");
/** Between two questions of a first letter the page stays, with a file that is on its way there. */
export const isQuestion = ({ pathname, search }: URL, from: URL) => pathname === from.pathname && ![null, CHECK].includes(stepOf(search)) && stepOf(from.search) !== CHECK;

type Step = { from: string; search: string };
/** What this page has put on top of the letter since it was loaded, the newest last. */
let above: Step[] = [];
let path = "";
/** On the way back to the letter the browser needs a moment, the page does not. `next` is where somebody goes from there meanwhile. */
let leaving: { next: Step | null } | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };

/** How far above the letter this address is. 0 when this page did not lead here. */
const height = () => (path === location.pathname ? above.findIndex(({ search }) => search === location.search) + 1 : 0);

/** `from` is where Back leads to from there. */
export function pushAddress(search: string, from = "") {
  // Set now, the step back that is still under way would take it away again.
  if (leaving) leaving.next = { from, search };
  else {
    above = [...above.slice(0, height()), { from, search }];
    path = location.pathname;
    history.pushState(null, "", search);
  }
  tell();
}

export function replaceAddress(search: string) {
  history.replaceState(null, "", search || location.pathname);
  tell();
}

/** One step back, when that is known to be `to`. */
export function backTo(to: string) {
  if (above[height() - 1]?.from !== to) return false;
  history.back();
  return true;
}

/** Back to the letter, also over several steps. The browser then shows the place where it was read, or its beginning with `toTop`. */
export function leaveAddress({ toTop = false } = {}) {
  const steps = height();
  if (leaving) leaving.next = null;
  else if (!steps) {
    replaceAddress("");
    // The page was loaded up here, so the browser knows no place in the letter.
    requestAnimationFrame(() => window.scrollTo(0, 0));
    return;
  } else {
    leaving = { next: null };
    addEventListener("popstate", () => {
      const next = leaving?.next;
      leaving = null;
      if (next) pushAddress(next.search, next.from);
      if (next || toTop) requestAnimationFrame(() => window.scrollTo(0, 0));
    }, { once: true });
    history.go(-steps);
  }
  tell();
}

/** What the address asks for: `edit`, or a `step`. */
export function useAddress() {
  const served = useSearchParams().toString();
  return new URLSearchParams(useSyncExternalStore(subscribe, read, () => served));
}

const read = () => new URLSearchParams(leaving ? leaving.next?.search : location.search).toString();
function subscribe(listener: () => void) {
  listeners.add(listener);
  addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    removeEventListener("popstate", listener);
  };
}

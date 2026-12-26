import { useSyncExternalStore } from "react";
import { whenIdle } from "../../lib/idle";

/** What opens over a page: each has a folder "(.)<name>" in app/@overlay and a line in components/shell/overlay-frame.tsx. */
export type Panel = "buyers" | "login" | "seller" | "signup";

/** The one that the page at this address opens in, when somebody goes there from another page. */
export const panelOf = (address: string) => /^\/(buyers(?=\/[^/]+$)|login$|seller(?=\/invite\/[^/]+$)|signup$)/.exec(address.split(/[?#]/)[0])?.[1] as Panel | undefined;

/** Whose scripts are here, or will be in a moment. */
const known = new Set<Panel>();

/**
 * The pages of one kind share their scripts. The first link to one that stands on a page loads them for all, once the
 * browser has nothing else to do. Otherwise the first buyer somebody opens would take one more trip to the server.
 */
export function loadAhead(panel: Panel, load: () => void) {
  if (known.has(panel)) return;
  known.add(panel);
  let begun = false;
  const callOff = whenIdle(() => { begun = true; load(); });
  return () => {
    if (begun) return;
    callOff();
    known.delete(panel);
  };
}

/** The address of the page that is on its way into the panel. */
let coming: string | null = null;
let goTo: ((address: string) => void) | null = null;
const watchers = new Set<() => void>();

/** Goes to a page that opens over this one. Its panel is there at once. False where there is no frame that could do it. */
export function openOver(address: string) {
  goTo?.(address);
  return goTo !== null;
}

/** For the frame: it opens the panel, and says until when the page for it is on its way. */
export function onOpenOver(open: (address: string) => void) {
  goTo = open;
  return () => { goTo = null; };
}
export function nowComing(address: string | null) {
  coming = address;
  for (const watcher of [...watchers]) watcher();
}

/** Whether such a page is on its way. Any change of the address meanwhile would stop it. */
export const isOpening = () => coming !== null;
/** Whether it is this one. */
export const useIsOpening = (address: string) => useSyncExternalStore((watcher) => {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}, () => coming === address, () => false);

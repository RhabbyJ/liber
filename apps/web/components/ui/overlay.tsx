"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { stepNow } from "../../lib/history-step";
import { Icon } from "../icon";
import { BackLink } from "./back-link";
import { useSoftLeave, useSwipedAway } from "./leave";
import { useKeyboard, useStillTop } from "./place";
import { ToastList } from "./toast";
import { isHeld, useWayOut } from "./way-out";

const CloseOverlay = createContext<(() => void) | null>(null);
/** The address of a page that is not there yet, although its panel is. */
const Ahead = createContext<string | null>(null);

/** Whether a page lies over another one at this moment. */
let isOpen = false;
const watchers = new Set<() => void>();
function setOpen(now: boolean) {
  isOpen = now;
  for (const watcher of [...watchers]) watcher();
}
function watch(watcher: () => void) {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

/** Where somebody was at each step of the browser's history: how far down, and at which link. */
const left = new Map<string, { link: string | null; pathname: string; top: number }>();

/**
 * The list below opened one item, and the arrows led on to others. Whoever closes goes on at the one they saw last. The
 * panel of a pin lies over the list and comes after it, so where both show the item, the last one is the one in front.
 */
function goOnAt(pathname: string) {
  const card = [...document.querySelectorAll<HTMLElement>(`.shell [data-id="${CSS.escape(pathname.split("/").at(-1)!)}"]`)].at(-1);
  // Another page has opened over the list instead: nobody sees it now.
  if (!card || document.querySelector("dialog[open]") || card.contains(document.activeElement)) return;
  card.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
  // Whoever comes straight back finds the list as they left it. Bars cover a card up to its edge, a floating button does not.
  const { height, left, top } = card.getBoundingClientRect();
  if (!card.contains(document.elementFromPoint(left + 16, top + height / 2))) card.scrollIntoView({ block: "center" });
}

/**
 * The panel that pages open in over the one a person came from, see components/shell/overlay-frame.tsx. What is underneath
 * stays alive, the address is the page's own, and Back, Escape and a press beside it return. `form` is for a form of a few
 * fields: as wide as a dialog, with a cross instead of a bar. `data-focus=""` marks where to start.
 */
export function Overlay({ ahead, children, form = false, label }: {
  /** The address of the page that belongs in here, as long as that is still on its way. */
  ahead: string | null;
  children: ReactNode;
  form?: boolean;
  label: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const shown = useRef(pathname);
  const lastLink = useRef<string | null>(null);
  const close = useCallback(() => {
    // Of two quick presses the second would go back one page too far.
    if (closing.current || isHeld(ref.current)) return;
    closing.current = true;
    setTimeout(() => { closing.current = false; }, 500);
    if (!ahead) router.back();
    // There is no step to take back yet. Any change of the address stops a page that is on its way, also one to where we
    // are. With its own mark (`__NA`) in what we hand over, Next.js would take it for one of its own and not notice.
    else history.replaceState({ ...history.state, __NA: undefined }, "", location.href);
  }, [ahead, router]);
  const wayOut = useWayOut(ref, close, () => closing.current);

  useSoftLeave(ref, { unless: useSwipedAway() });
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    setOpen(true);
    return () => {
      dialog?.close();
      setOpen(false);
      // React hears of no focus while it takes the overlay away, and the list below has to know where it is. A frame later,
      // because right after a step back the browser puts the window back to where it was.
      requestAnimationFrame(() => goOnAt(shown.current));
    };
  }, []);
  useStillTop(ref);
  useKeyboard(ref);
  // The next item starts at its top, and one that Back returns to where it was left.
  useLayoutEffect(() => {
    const [body, step] = [bodyRef.current, stepNow()];
    shown.current = pathname;
    // Whoever has come back a step can take the next one at once.
    closing.current = false;
    if (!body || ahead) return;
    const before = step ? left.get(step) : undefined;
    const here = before?.pathname === pathname ? before : { link: null, pathname, top: 0 };
    lastLink.current = here.link;
    body.scrollTo({ top: here.top });
    const onScroll = () => { here.top = body.scrollTop; left.set(step, here); };
    const onFocus = ({ target }: FocusEvent) => {
      const link = (target as Element).closest("a")?.getAttribute("href");
      if (link) { here.link = link; left.set(step, here); }
    };
    body.addEventListener("focusin", onFocus);
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      body.removeEventListener("focusin", onFocus);
      body.removeEventListener("scroll", onScroll);
    };
  }, [ahead, pathname]);
  // The arrow, space and page keys scroll what has the focus: the link that led on from here, for somebody who comes back,
  // what the page has marked, or all of it. When a skeleton gives way, the focus goes with it.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let isPlaced = false;
    const wanted = () => (lastLink.current && body.querySelector<HTMLElement>(`a[href="${CSS.escape(lastLink.current)}"]`)) || body.querySelector<HTMLElement>("[data-focus]");
    const place = () => {
      const start = wanted();
      isPlaced ||= start !== null;
      (start ?? body).focus({ preventScroll: true });
    };
    const hold = () => {
      const { activeElement } = document;
      if (activeElement === document.body || (!isPlaced && activeElement === body && wanted())) place();
    };
    // The arrow to the next buyer has taken the focus over by itself.
    if (!body.contains(document.activeElement) || document.activeElement === body) place();
    const watcher = new MutationObserver(hold);
    watcher.observe(body, { childList: true, subtree: true });
    return () => watcher.disconnect();
  }, [pathname]);

  return (
    <dialog
      aria-label={label}
      className={form ? "dialog overlay-form" : "overlay"}
      ref={ref}
      {...wayOut}
    >
      <CloseOverlay value={close}>
        {form ? <button aria-label="Close" className="icon-button overlay-close" onClick={close} type="button"><Icon name="close" size={22} /></button> : null}
        <div className="overlay-body" ref={bodyRef} tabIndex={-1}><Ahead value={ahead}>{children}</Ahead></div>
      </CloseOverlay>
      <ToastList />
    </dialog>
  );
}

/** The bar on top of a detail page: back on the left, what one can do with it on the right. It stays in view. */
export function DetailBar({ actions, back }: { actions?: ReactNode; back: { href: string; label: string } }) {
  const close = useContext(CloseOverlay);
  const text = <><Icon name="chevron-left" size={20} />{back.label}</>;
  return (
    <div className="detail-bar">
      {close ? <button className="back-link" onClick={close} type="button">{text}</button> : <BackLink href={back.href}>{text}</BackLink>}
      {actions ? <div className="detail-bar-actions">{actions}</div> : null}
    </div>
  );
}

/** Whether this is shown over another page, for the rare part that has to differ. */
export const useInOverlay = () => useContext(CloseOverlay) !== null;

/** The address of the page this belongs to. In a panel that has opened `ahead` of its page the browser still stands on the one below. */
export function useOwnAddress() {
  const [pathname, search] = [usePathname(), useSearchParams()];
  const ahead = useContext(Ahead);
  if (ahead === null) return { ahead: false, pathname, search };
  const [path, query] = ahead.split("?");
  return { ahead: true, pathname: path!, search: new URLSearchParams(query) };
}

/** Reads the page again, as soon as no other one lies over it: see lib/fresh-page.ts for why it has to wait. */
export function useRefreshBelow() {
  const router = useRouter();
  const covered = useCovered();
  const waits = useRef(false);
  useEffect(() => {
    if (covered || !waits.current) return;
    waits.current = false;
    router.refresh();
  }, [covered, router]);
  return useCallback(() => { if (isOpen) waits.current = true; else router.refresh(); }, [router]);
}

/** Whether another page lies over this one. Nobody sees it then, so it rests: see lib/fresh-page.ts. */
export function useCovered() {
  const inOverlay = useInOverlay();
  return useSyncExternalStore(watch, () => isOpen, () => false) && !inOverlay;
}

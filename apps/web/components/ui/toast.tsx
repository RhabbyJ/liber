"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { FLASH_COOKIE, readFlash } from "../../lib/flash";
import { loginFor } from "../../lib/login-link";
import { plansFrom } from "../../lib/plans-link";
import { useDisconnected } from "../../lib/online";
import { Icon } from "../icon";
import { useSoftLeave } from "./leave";
import { PanelLink } from "./panel-link";

type ToastAction = { href: string; label: string } | { label: string; onClick: () => void };
type Toast = { about?: string; action?: ToastAction; id: number; message: string };

const NONE: Toast[] = [];
/** What comes closer to them than this (in px) is in their way. */
const TOAST_GAP = 8;
let toasts = NONE;
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

function dismiss(id: number) {
  publish(toasts.filter((toast) => toast.id !== id));
}

/**
 * A short confirmation at the bottom of the screen: `toast("Saved")`, or with one link or an undo.
 * A newer one about the same thing (its id) takes the older one's place, so an outdated undo never stays. The same words
 * stand there once, unless they can be undone: whoever deletes two photos one after the other can bring back both.
 */
export function toast(message: string, action?: ToastAction, about?: string) {
  const id = nextId++;
  const isOver = (item: Toast) => (about !== undefined && item.about === about) || (item.message === message && !(item.action && "onClick" in item.action));
  publish([...toasts.filter((item) => !isOver(item)).slice(-2), { about, action, id, message }]);
  const time = action ? 9_000 : 5_000;
  // It does not go away while somebody points at it, has reached it with the keyboard, or looks at another tab.
  const leave = () => {
    if (document.hidden) document.addEventListener("visibilitychange", () => setTimeout(leave, time), { once: true });
    else if (document.querySelector(`[data-toast="${id}"]:is(:hover, :focus-within)`)) setTimeout(leave, 2_000);
    else dismiss(id);
  };
  setTimeout(leave, time);
}

/** Takes the message about something away as soon as somebody goes on with it: until the next one comes, its undo would be out of date. */
export const dropToast = (about: string) => publish(toasts.filter((toast) => toast.about !== about));

/** The page was made for somebody else, or by a LiberDoor that has been replaced since. Only loading it again helps. */
export const needsLoading = (code: string) => ["OTHER_PERSON", "OUTDATED"].includes(code);

/** Says why something was refused. Somebody whose session has ended logs in and comes back here. */
export function toastRefusal({ code, message }: { code: string; message: string }) {
  toast(message, code === "SIGNED_OUT" ? { href: loginFor(location.pathname + location.search), label: "Log in" }
    : needsLoading(code) ? { label: "Load page", onClick: () => location.reload() }
      : code === "PLAN_LIMIT" ? { href: plansFrom(location.pathname + location.search), label: "See plans" } : undefined, message);
}

/** Rendered once by the shell. Also shows the message that logging in or out left behind with `flash()`. */
export function Toasts() {
  const pathname = usePathname();
  const search = useSearchParams();

  // Whoever has got to where a message leads does not need it any more.
  useEffect(() => {
    publish(toasts.filter(({ action }) => !(action && "href" in action && action.href.split(/[?#]/)[0] === pathname)));
  }, [pathname]);
  useEffect(() => {
    const message = readFlash(document.cookie);
    if (!message) return;
    document.cookie = `${FLASH_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    toast(message);
  }, [pathname, search]);

  return <ToastList />;
}

/**
 * The messages themselves. A dialog and a page over a page bring their own, because what is behind them cannot be reached
 * while they are open, and so does a chat, which has them under its head. `fresh` leaves out what was said before.
 */
export function ToastList({ fresh = false }: { fresh?: boolean }) {
  const [first] = useState(() => (fresh ? nextId : 0));
  const items = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => toasts, () => NONE).filter(({ id }) => id >= first);
  // Links and refreshes wait until the connection is back (next.config.mjs). This says why nothing moves.
  const isOffline = useDisconnected();
  const box = useRef<HTMLDivElement>(null);
  const count = items.length + Number(isOffline);

  // They stand above the bar with a page's main action and above a button that floats over it, however high those are.
  // Such a bar goes up with the end of the page, grows, or comes with the next page while they are still there. One that
  // rests in the middle of the page is not in their way: they stay at the bottom.
  useLayoutEffect(() => {
    const list = box.current;
    if (!list || !count) return;
    const place = () => {
      const cover = (height: number) => list.style.setProperty("--covered", `${Math.round(height)}px`);
      cover(0);
      let { bottom, height } = list.getBoundingClientRect();
      const bars = [...list.parentElement!.querySelectorAll(".action-bar, [data-floating]")].map((bar) => bar.getBoundingClientRect());
      // From below: above one of them the next one can be in the way.
      for (const bar of bars.sort((a, b) => b.bottom - a.bottom)) {
        const touches = bar.height > 0 && bar.top < bottom + TOAST_GAP && bar.bottom > bottom - height - TOAST_GAP;
        if (!touches || bar.top < innerHeight * 0.4) continue;
        cover(innerHeight - bar.top);
        ({ bottom, height } = list.getBoundingClientRect());
      }
    };
    place();
    const timer = setInterval(place, 250);
    window.addEventListener("scroll", place, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      window.removeEventListener("scroll", place, { capture: true });
    };
  }, [count]);

  // The pressed button goes away with its message. The keyboard then goes on where it was before.
  const cameFrom = useRef<HTMLElement | null>(null);
  const close = (id: number) => {
    dismiss(id);
    if (cameFrom.current?.isConnected) cameFrom.current.focus({ preventScroll: true });
  };

  return (
    <div
      aria-atomic="false" // or every new one has all the others read out again
      aria-live="polite"
      className="toasts"
      onFocus={({ currentTarget, relatedTarget }) => {
        if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))) cameFrom.current = relatedTarget as HTMLElement | null;
      }}
      ref={box}
      role="status"
    >
      {isOffline ? <div className="toast" data-plain="">You&apos;re offline. Reconnecting…</div> : null}
      {items.map((item) => <Message close={() => close(item.id)} key={item.id} {...item} />)}
    </div>
  );
}

function Message({ action, close, id, message }: Toast & { close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useSoftLeave(box);
  return (
    <div className="toast" data-toast={id} ref={box}>
      <span>{message}</span>
      {action && ("href" in action
        ? <PanelLink href={action.href} onClick={() => dismiss(id)}>{action.label}</PanelLink>
        : <button onClick={() => { action.onClick(); close(); }} type="button">{action.label}</button>)}
      <button aria-label="Dismiss" onClick={close} type="button"><Icon name="close" size={18} /></button>
    </div>
  );
}

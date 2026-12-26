"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LiveRefresh } from "../invites/live-refresh";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";

/**
 * Text that is being saved arrives also when the page is left, and a refusal is said on the next one. "busy": nothing would
 * be lost, but the page stays as it is for now. It is about to come with the answer to what was saved, and reading it
 * again would bring older facts back, or somebody is choosing photos.
 */
type Reason = "busy" | "saving" | "sending" | "typed";
type Lost = Exclude<Reason, "busy" | "saving">;
type Kept = {
  /** Something typed is not saved yet, or photos are being chosen: that has a bar of its own. */
  dirty: boolean;
  /** The same, or a file is on its way. */
  held: boolean;
  keep: (part: string, reason: Reason | null) => void;
  /** Does it, after asking when something would be lost. For a button that leads away from the page. */
  leave: (go: () => void) => void;
};
const Unsaved = createContext<Kept>({ dirty: false, held: false, keep: () => undefined, leave: (go) => go() });

/** A part of the page tells here that something in it would be lost: text that is not saved, or files on their way. */
export const useUnsaved = () => useContext(Unsaved);

/**
 * Asks before the page is left while something would be lost: by a link, by Back, or by closing the tab, where the
 * browser asks in its own words.
 */
export function AskBeforeLeaving({ children, stays }: {
  children: ReactNode;
  /** For addresses under which the page stays as it is, like another of its steps: nothing is lost on the way there. */
  stays?: (to: URL, from: URL) => boolean;
}) {
  const parts = useRef(new Map<string, Reason>());
  const [{ dirty, held }, setState] = useState({ dirty: false, held: false });
  const [asked, setAsked] = useState<{ go: () => void; reason: Lost } | null>(null);
  /** Where this page stands. Only for browsers that tell of Back once the address is another one already. */
  const stands = useRef<{ address: string; state: unknown } | null>(null);
  const note = useCallback(() => { stands.current = { address: location.href, state: history.state }; }, []);
  useEffect(note);

  const keep = useCallback((part: string, reason: Reason | null) => {
    if (reason) note();
    if (reason) parts.current.set(part, reason);
    else parts.current.delete(part);
    const next = { dirty: [...parts.current.values()].some((one) => one !== "sending"), held: parts.current.size > 0 };
    setState((now) => (now.dirty === next.dirty && now.held === next.held ? now : next));
  }, [note]);

  const lost = useCallback(() => (["typed", "sending"] as const).find((reason) => [...parts.current.values()].includes(reason)), []);
  const leave = useCallback((go: () => void) => {
    const reason = lost();
    if (reason) setAsked({ go, reason });
    else go();
  }, [lost]);

  useEffect(() => {
    const ask = (reason: Lost, go: () => void) => setAsked({ go: () => { parts.current.clear(); go(); }, reason });
    const here = (to: URL, from = new URL(location.href)) => (to.pathname === from.pathname && to.search === from.search) || Boolean(stays?.(to, from));

    function onClick(event: MouseEvent) {
      const reason = lost();
      if (!reason || event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.origin !== location.origin || link.hasAttribute("download") || here(new URL(link.href))) return;
      event.preventDefault();
      event.stopPropagation();
      ask(reason, () => link.click()); // which then does what it always does
    }
    function onBack(event: NavigateEvent) {
      const { cancelable, destination, navigationType } = event;
      const reason = lost();
      if (!reason || navigationType !== "traverse" || !cancelable || here(new URL(destination.url))) return;
      event.preventDefault();
      ask(reason, () => window.navigation.traverseTo(destination.key));
    }
    /** For Safari before 26.2 and Firefox before 147, which cannot stop a step Back: it is made undone, and again after the question. */
    function onPop(event: PopStateEvent) {
      const [reason, stood] = [lost(), stands.current];
      if (!reason || !stood || here(new URL(location.href), new URL(stood.address))) { note(); return; }
      event.stopImmediatePropagation();
      const { scrollY } = window;
      history.pushState(stood.state, "", stood.address);
      requestAnimationFrame(() => scrollTo(0, scrollY));
      ask(reason, () => history.back());
    }
    const onClose = (event: BeforeUnloadEvent) => { if ([...parts.current.values()].some((reason) => reason !== "busy")) event.preventDefault(); };

    // On the window and before anybody else, so a link never starts to move.
    window.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onClose);
    const { navigation } = window as { navigation?: Navigation };
    if (navigation) navigation.addEventListener("navigate", onBack);
    else window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onClose);
      navigation?.removeEventListener("navigate", onBack);
      window.removeEventListener("popstate", onPop, true);
    };
  }, [lost, note, stays]);

  const value = useMemo(() => ({ dirty, held, keep, leave }), [dirty, held, keep, leave]);
  const stay = () => setAsked(null);
  return (
    <Unsaved value={value}>
      {children}
      <Dialog onClose={stay} open={asked !== null} title={asked?.reason === "sending" ? "Stop uploading?" : "Discard your changes?"}>
        <DialogBody>
          <p>{asked?.reason === "sending" ? "Some files are still on their way. The ones that are done stay." : "What you changed on this page isn't saved yet."}</p>
        </DialogBody>
        <DialogFoot>
          <button className="button danger-quiet" onClick={() => { stay(); asked?.go(); }} type="button">{asked?.reason === "sending" ? "Stop" : "Discard"}</button>
          <button className="button" data-focus="" onClick={stay} type="button">{asked?.reason === "sending" ? "Keep uploading" : "Keep editing"}</button>
        </DialogFoot>
      </Dialog>
    </Unsaved>
  );
}

/** Keeps the page current, but not while something would be lost: after a session has ended, reading it again leads to the login. */
export function LiveWhenSaved({ asOf }: { asOf: string }) {
  return useUnsaved().held ? null : <LiveRefresh asOf={asOf} />;
}

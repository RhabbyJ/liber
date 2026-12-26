"use client";

import { createContext, useCallback, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

/** How far a document has come. "shut": nobody asked for it yet. "away": this device shows it in another tab only, and it was not opened there yet. */
export type PaperState = "away" | "failed" | "loading" | "shown" | "shut";
/** A document one has to have seen before approving. `name` is what it is called in the middle of a sentence. */
type Needed = { id: string; name: string };

type Deciding = {
  ask: Dispatch<SetStateAction<string | null>>;
  /** The question that is open, by the id of its button. */
  asked: string | null;
  /** The bar at the bottom of the window. Questions open in it. */
  bar: HTMLElement | null;
  /** A document can't be shown, so there is no approving it. */
  isBlind: boolean;
  /** Whether a decision may be made now. `looked`: only once its documents have been on the screen. Asking says why not. */
  may: (looked?: boolean) => boolean;
  setBar: (bar: HTMLElement | null) => void;
  /** A document on the page says how far it is. */
  tell: (id: string, state: PaperState) => void;
  /** Why it can't be approved now, for whoever tried. */
  why: string | null;
};
const Context = createContext<Deciding | null>(null);
export const useDeciding = () => useContext(Context);

/** One case on the screen: nothing is approved before its documents could be seen. Give it the address of the case as its key. */
export function DecidingProvider({ children, needs = [] }: { children: ReactNode; needs?: Needed[] }) {
  const [asked, ask] = useState<string | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [isHasty, setHasty] = useState(false);
  const [papers, setPapers] = useState<Record<string, PaperState>>({});
  const tell = useCallback((id: string, state: PaperState) => setPapers((now) => (now[id] === state ? now : { ...now, [id]: state })), []);

  const states = needs.map(({ id, name }) => ({ name, state: papers[id] ?? "shut" }));
  const failed = states.find(({ state }) => state === "failed");
  const missing = states.find(({ state }) => state !== "shown");
  const why = failed ? `Without the ${failed.name} this can't be approved.` : isHasty && missing ? first(missing, needs.length) : null;

  function may(looked = false) {
    if (!looked || !missing) return true;
    setHasty(true);
    return false;
  }
  return <Context value={{ ask, asked, bar, isBlind: Boolean(failed), may, setBar, tell, why }}>{children}</Context>;
}

function first({ name, state }: { name: string; state: PaperState }, count: number) {
  if (state === "shut") return `Show the ${count > 1 ? "documents" : "document"} first.`;
  return state === "away" ? `Open the ${name} first.` : `The ${name} is still loading.`;
}

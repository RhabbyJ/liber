import { useSyncExternalStore } from "react";
import { onPersonChange } from "../../lib/whose-tab";

// What a seller still owes, by home. It is nobody's business, LiberDoor's included: it stays in this tab, is never sent or
// stored, and is gone when the page is loaded again.
const payoffs = new Map<string, number>();
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };
if (typeof window !== "undefined") onPersonChange(() => { payoffs.clear(); tell(); });

export function setPayoff(homeId: string, cents: number | null) {
  if (cents) payoffs.set(homeId, cents);
  else payoffs.delete(homeId);
  tell();
}

/** In cents, or null when nothing was entered. */
export const usePayoff = (homeId: string) => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}, () => payoffs.get(homeId) ?? null, () => null);

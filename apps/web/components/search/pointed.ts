import { useSyncExternalStore } from "react";

/**
 * What the pointer or the keyboard is on: a card shows its places on the map, a pin its buyers in the list. Kept outside
 * of React's tree, so only the two sides that react to it draw anything anew.
 */
type Pointed = { by: "card" | "pin"; places: readonly string[] } | null;

let pointed: Pointed = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function pointAt(next: Pointed) {
  if (next === pointed) return;
  pointed = next;
  for (const listener of listeners) listener();
}

/** The places a card or a pin stands for while somebody points at it, otherwise null. */
export function usePointed(by: "card" | "pin") {
  return useSyncExternalStore(subscribe, () => (pointed?.by === by ? pointed.places : null), () => null);
}

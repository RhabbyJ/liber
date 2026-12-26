import { useMemo, useSyncExternalStore } from "react";
import { onPersonChange } from "../../lib/whose-tab";
import type { SavedMark, SavedMarks } from "../../server/search/saved-searches";

/**
 * What this person saved, changed or deleted since the page was loaded, by id (null: deleted). The map and the list of
 * saved searches both read it, so an older answer of the server never wins over a press. A newer one does: the same person
 * may have gone on with another device.
 */
const NOTHING: ReadonlyMap<string, SavedMark | null> = new Map();
let since = NOTHING;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function publish(next: typeof since) {
  since = next;
  for (const listener of listeners) listener();
}
onPersonChange(() => publish(NOTHING));

export const searchKept = (mark: SavedMark) => publish(new Map(since).set(mark.id, mark));
export const searchDropped = (id: string) => publish(new Map(since).set(id, null));

/** The saved searches the server knew, with everything done since. One it did not know by then has been deleted elsewhere. */
export function withSince<T extends SavedMark>({ asOf, marks }: SavedMarks<T>, changes: ReadonlyMap<string, SavedMark | null>): (SavedMark | T)[] {
  const known = new Set(marks.map(({ id }) => id));
  const added = [...changes.values()].filter((mark) => mark !== null).filter(({ at, id }) => !known.has(id) && at > asOf);
  return [...added, ...marks.flatMap((mark) => {
    const change = changes.get(mark.id);
    return change === null ? [] : [change && change.at > mark.at ? { ...mark, ...change } : mark];
  })];
}

export function useSavedMarks<T extends SavedMark>(fromServer: SavedMarks<T>) {
  const changes = useSyncExternalStore(subscribe, () => since, () => NOTHING);
  return useMemo(() => withSince(fromServer, changes), [changes, fromServer]);
}

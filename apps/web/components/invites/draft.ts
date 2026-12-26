"use client";

import { useState, useSyncExternalStore } from "react";

const PREFIX = "liber-draft:";
const never = () => () => {};

/** The storage can be full, or switched off. Then a draft lives as long as the page. */
export function stored(key: string) {
  try { return sessionStorage.getItem(PREFIX + key); } catch { return null; }
}

function read<T extends object>(kept: string | null): Partial<T> {
  try { return JSON.parse(kept ?? "{}") as Partial<T>; } catch { return {}; }
}

export function store(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, value);
  } catch { /* See above. */ }
}

/**
 * What somebody has written and not sent, kept in this tab: closing the page by accident, or leaving it to fix
 * something, loses nothing. `key` has to say whose it is, because the next person may sign in in the same tab.
 */
export function useDraft<T extends object>(key: string, empty: T) {
  const kept = useSyncExternalStore(never, () => stored(key), () => null);
  const [own, setOwn] = useState<T | null>(null);
  const draft = own ?? { ...empty, ...read<T>(kept) };
  return {
    draft,
    /** It was sent. It stays on the screen until the page is gone. */
    forget() { setOwn(draft); store(key, null); },
    write(next: T) { setOwn(next); store(key, JSON.stringify(next)); },
  };
}

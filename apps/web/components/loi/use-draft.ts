"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { onPersonChange } from "../../lib/whose-tab";
import { keepDraft, type DraftKeeper, type DraftSource } from "./draft-keeper";

/** By conversation and side, for as long as this tab lives: closing the letter and coming back finds what was typed, saved or not. */
const keepers = new Map<string, DraftKeeper>();
if (typeof window !== "undefined") onPersonChange(() => keepers.clear());

function keeperOf(key: string, source: DraftSource, refresh: () => void) {
  // The server renders for everybody, so it must not remember anybody's.
  if (typeof window === "undefined") return keepDraft(source, refresh);
  const keeper = keepers.get(key) ?? keepDraft(source, refresh);
  keepers.set(key, keeper);
  return keeper;
}

export type Draft = ReturnType<typeof useDraft>;

/** What somebody writes in a letter, saved while they type, when they or the connection come back, and before the page goes away. */
export function useDraft(conversationId: string, { base, letterId, role, sequence, terms, version }: DraftSource) {
  const router = useRouter();
  const [keeper] = useState(() => keeperOf(`${conversationId} ${role}`, { base, letterId, role, sequence, terms, version }, () => router.refresh()));
  const view = useSyncExternalStore(keeper.subscribe, keeper.view, keeper.view);

  useEffect(() => keeper.follow({ base, letterId, role, sequence, terms, version }), [base, keeper, letterId, role, sequence, terms, version]);
  useEffect(() => {
    const { pathname } = location;
    const save = () => void keeper.flush();
    const leave = () => { if (document.visibilityState === "hidden") save(); };
    const warn = (event: BeforeUnloadEvent) => { if (keeper.unsaved()) event.preventDefault(); };
    document.addEventListener("visibilitychange", leave);
    // They may have logged in again in another tab.
    addEventListener("focus", save);
    addEventListener("online", save);
    addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      removeEventListener("focus", save);
      removeEventListener("online", save);
      removeEventListener("beforeunload", warn);
      // The letter behind it says whether somebody has begun an answer.
      void keeper.flush().then(() => { if (keeper.view().saving.kind === "saved" && location.pathname === pathname) router.refresh(); });
    };
  }, [keeper, router]);

  return { ...view, change: keeper.change, discard: keeper.discard, save: keeper.save, settle: keeper.settle, submit: keeper.submit };
}

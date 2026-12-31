"use client";

import { useEffect, useRef } from "react";
import type { DealState } from "../../lib/deal-text";
import { useFreshPage } from "../../lib/fresh-page";
import { Shows } from "../shell/shows";
import { toast } from "../ui/toast";

/** Keeps an open letter current: when the other person acts, when their chat ends or is on hold, and when the time is up (`until`). */
export function LetterLive({ asOf, conversationId, deal, letterIds, news, stand, until }: {
  asOf: string;
  conversationId: string;
  /** Whether the chat goes on, and what to say when that has just changed. Null when this person ended it here by saying something else. */
  deal: { kind: DealState["kind"]; text: string | null };
  letterIds: string[];
  /** What the other person did last, or that nobody answered. Null after something this person did. */
  news: string | null;
  /** The newest version and what has become of it: "3 DECLINED". */
  stand: string;
  until: string | null;
}) {
  // Another letter may be about the same home: how many there are to compare, and with whom a seller has already agreed.
  useFreshPage({ asOf, matters: (hint) => hint.kind === "loi" || (hint.conversationId === conversationId && hint.kind !== "read"), until });
  // The page shows the whole exchange, whichever of its letters the address names.
  const pages = letterIds.map((id) => `/negotiations/${id}`);
  const [about] = pages;

  // The page changes by itself, perhaps while somebody reads another part of it. A line says why.
  const { kind, text: why } = deal;
  const before = useRef({ kind, stand });
  useEffect(() => {
    const { kind: was, stand: stood } = before.current;
    before.current = { kind, stand };
    const words = was !== kind ? why : stood !== stand ? news : null;
    const showTop = () => { window.scrollTo(0, 0); document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }); };
    // The bell says the same of a chat that has ended. The later of the two takes the place of the other.
    if (words) {
      toast(words, window.scrollY > 200 ? { label: "Show", onClick: showTop } : undefined, was !== kind ? `/messages/${conversationId}` : about);
      // A question that was open has gone, and the keyboard's place with it. Nothing scrolls: somebody may be reading another part.
      if (document.activeElement === document.body) document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    }
    // The button this person pressed is gone, and the top says what the letter is now.
    else if (stood !== stand && document.activeElement === document.body) showTop();
  }, [about, conversationId, kind, news, stand, why]);

  return <Shows pages={pages} />;
}

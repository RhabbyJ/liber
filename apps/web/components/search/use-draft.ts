import { useState } from "react";
import { useLater } from "../../lib/use-later";
import { useSearch } from "./search-context";

/**
 * A filter that somebody types or drags. What they do shows at once and counts once they have paused. When the filter
 * changes elsewhere, by "Clear" or Back, the box follows, but what means the same stays as it was typed. `read` says what a
 * draft means, and undefined as long as it means nothing: then the filter stays what it was.
 */
export function useDraft<Draft, Value>(value: Value, { read, say, write }: {
  read: (draft: Draft) => Value | undefined;
  say: (value: Value) => void;
  write: (value: Value) => Draft;
}) {
  const [draft, setDraft] = useState(() => write(value));
  const [shownFor, setShownFor] = useState(value);
  if (value !== shownFor) {
    setShownFor(value);
    if (read(draft) !== value) setDraft(() => write(value));
  }
  const later = useLater(say, value, useSearch().turn);
  const set = (next: Draft, pause: number) => {
    setDraft(() => next);
    const meant = read(next);
    later(meant === undefined ? value : meant, pause);
  };
  return { draft, set };
}

/** For amounts, which mean what they are. */
export const AS_IT_IS = { read: (amount: number | null) => amount, write: (amount: number | null) => amount };

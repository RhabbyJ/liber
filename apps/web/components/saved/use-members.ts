import { useCallback, useEffect, useMemo } from "react";
import { useMarksSince, type Since } from "../buyer/marks";
import { useRefreshBelow } from "../ui/overlay";

type Made = { changedAt?: string | null; id: string };

/**
 * Who is on a list of marked buyers now: everybody the server put on it at `asOf` (`ids`, of whom it shows `cards`, and those
 * who are not looking now, `gone`), unless what was done since says otherwise. `belongs` is the rule of that list, for them (`listed`) and
 * for anybody else. Whoever was marked in another tab, or just before the list was made, is asked for once for each thing
 * that was done: only the server has their card.
 */
export function useMembers(belongs: (marks: Since, listed: boolean) => unknown, { asOf, cards, gone, ids }: { asOf: string; cards: Made[]; gone: Made[]; ids: string[] }) {
  const since = useMarksSince(asOf, useMemo(() => new Map([...cards, ...gone].map(({ changedAt, id }) => [id, changedAt])), [cards, gone]));
  const refresh = useRefreshBelow();
  const missing = [...since].filter(([id, marks]) => belongs(marks, false) && !marks.sending && !ids.includes(id) && !gone.some((one) => one.id === id)).map(([id, { changedAt }]) => `${id} ${changedAt}`).join();
  useEffect(() => { if (missing) refresh(); }, [missing, refresh]);
  return useCallback((id: string) => !since.has(id) || Boolean(belongs(since.get(id)!, true)), [belongs, since]);
}

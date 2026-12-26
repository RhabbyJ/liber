"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { countOf } from "../../lib/format";
import type { BuyerList } from "../../server/buyers/saved";
import { useAway, type Since } from "../buyer/marks";
import { Empty } from "../ui/feedback";
import { BuyerGrid } from "./buyer-grid";
import { byDay } from "./by-day";
import type { HomeOption } from "./choice";
import type { SavedView } from "./saved-address";
import { useListAddress } from "./use-list-address";
import { useMembers } from "./use-members";

/** Whoever the server put on it was opened, whatever this tab knows of that. */
const isViewed = ({ hidden, viewedAt }: Since, listed: boolean) => (listed || viewedAt) && !hidden;

/**
 * The buyers a seller opened lately, by day. `asOf`: when the server read them, which decides what "Today" is. `full`:
 * there were more than the list has room for.
 */
export function ViewedBuyers({ asOf, cards, full, gone, homes, ids, view }: BuyerList & { asOf: string; full: boolean; homes: HomeOption[]; view: SavedView }) {
  const address = useListAddress(view);
  const isOn = useMembers(isViewed, { asOf, cards, gone, ids });
  const isAway = useAway();
  const openedAt = useOpenedAt(cards, asOf);
  const { days, left, notLooking } = useMemo(() => {
    const kept = (id: string) => isOn(id) && !isAway(id, asOf);
    return { days: byDay(cards.filter(({ id }) => kept(id)), openedAt, new Date(asOf)), left: ids.filter(kept), notLooking: gone.filter(({ id }) => kept(id)) };
  }, [asOf, cards, gone, ids, isAway, isOn, openedAt]);

  if (!left.length && !notLooking.length) {
    return (
      <Empty actions={<Link className="button" href="/">Find buyers</Link>} icon="eye" title="No buyers viewed lately">
        Whoever you open stays here for 30 days, and longer with a note.
      </Empty>
    );
  }
  const count = countOf(left.length, "buyer");
  return <BuyerGrid address={address} count={full ? `The last ${count}` : count} gone={notLooking} groups={days} homes={homes} ids={left} selling />;
}

/**
 * When each of them was opened, as it was when this list first showed them. Opening somebody again puts them at the top,
 * but not under the eyes of whoever just came back to their place in the list: only once the list is opened anew.
 */
function useOpenedAt(cards: BuyerCardFacts[], asOf: string) {
  const [known, setKnown] = useState<ReadonlyMap<string, string>>(new Map());
  const added = cards.filter(({ id }) => !known.has(id));
  if (!added.length) return known;
  const all = new Map([...known, ...added.map(({ id, viewedAt }) => [id, viewedAt ?? asOf] as const)]);
  setKnown(all);
  return all;
}

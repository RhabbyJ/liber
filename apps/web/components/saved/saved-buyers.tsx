"use client";

import Link from "next/link";
import { useMemo } from "react";
import { countOf } from "../../lib/format";
import type { BuyerList } from "../../server/buyers/saved";
import { useAway, type Since } from "../buyer/marks";
import { Empty } from "../ui/feedback";
import { BuyerGrid } from "./buyer-grid";
import type { HomeOption } from "./choice";
import type { SavedView } from "./saved-address";
import { useListAddress } from "./use-list-address";
import { useMembers } from "./use-members";

const isSaved = ({ saved }: Since) => saved;

/** The buyers somebody saved, in the order of `view`. `asOf`: when the server read them. */
export function SavedBuyers({ asOf, cards, gone, homes, ids, selling, view }: BuyerList & { asOf: string; homes: HomeOption[]; selling: boolean; view: SavedView }) {
  const address = useListAddress(view);
  const isOn = useMembers(isSaved, { asOf, cards, gone, ids });
  const isAway = useAway();
  const { groups, left, notLooking } = useMemo(() => {
    const kept = (id: string) => isOn(id) && !isAway(id, asOf);
    return { groups: [{ cards: cards.filter(({ id }) => kept(id)) }], left: ids.filter(kept), notLooking: gone.filter(({ id }) => kept(id)) };
  }, [asOf, cards, gone, ids, isAway, isOn]);

  if (!left.length && !notLooking.length) {
    return (
      <Empty actions={<Link className="button" href="/">Find buyers</Link>} icon="heart" title="No saved buyers yet">
        Press the heart on a buyer to keep them here.
      </Empty>
    );
  }
  return <BuyerGrid address={address} count={countOf(left.length, "buyer")} gone={notLooking} groups={groups} homes={homes} ids={left} selling={selling} />;
}

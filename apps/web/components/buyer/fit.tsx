"use client";

import Link from "next/link";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { MatchList } from "../home/match-list";
import { LooksFor, Part } from "./buyer-view";
import { useCurrentPage } from "./current-page";
import { notStated } from "./invite-offer";

/** The chosen home against the buyer's wishes, line by line. */
export function Fit() {
  const { home } = useCurrentPage();
  if (!home?.lines.length) return null;
  const missing = notStated(home.lines);
  return (
    <Part level={1} title={`How ${home.facts.name} fits`}>
      <MatchList lines={home.lines} reader="SELLER" />
      {missing ? (
        <p className="soft">You haven&apos;t stated the {missing} of this home. <Link className="link" href={`/seller/properties/${home.facts.id}/edit`}>Add what&apos;s missing</Link></p>
      ) : null}
    </Part>
  );
}

/** What the comparison above does not name: the rooms, while the home is a piece of land, and extras of which it has none. */
export function OtherWishes({ buyer }: { buyer: BuyerFacts }) {
  const { home } = useCurrentPage();
  return <LooksFor buyer={buyer} level={1} named={home?.lines.map(({ key }) => key)} />;
}

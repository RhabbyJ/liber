"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { BuyerFacts } from "../../lib/buyer-facts";
import type { MatchLine } from "../../lib/match";
import { MatchList } from "../home/match-list";
import { Icon } from "../icon";
import { LooksFor, Part } from "./buyer-view";
import { useCurrentPage } from "./current-page";
import styles from "./fit.module.css";
import { notStated } from "./invite-offer";

/** So few lines are not worth a press. */
const SHOWN = 2;

/** The chosen home against the buyer's wishes. What fits says little line by line, so it is folded; what misses stands open. */
export function Fit() {
  const { home } = useCurrentPage();
  if (!home?.lines.length) return null;
  const { facts: { id, name }, lines } = home;
  const missing = notStated(lines);
  const open = lines.filter(({ result }) => result === "misses" || result === "unknown");
  const rest = lines.filter((line) => !open.includes(line));
  const fits = rest.filter(({ result }) => result === "fits").length;
  if (!open.length && rest.length > SHOWN) {
    return <section className="section"><Fold lines={rest}><h2>{name} fits {fits > 1 ? `all ${fits} wishes` : "every wish"}</h2></Fold></section>;
  }
  const isFolded = rest.length > SHOWN;
  return (
    <Part level={1} title={`How ${name} fits`}>
      <MatchList lines={isFolded ? open : lines} reader="SELLER" />
      {missing ? (
        <p className="soft">You haven&apos;t stated the {missing} of this home. <Link className="link" href={`/seller/properties/${id}/edit`}>Add what&apos;s missing</Link></p>
      ) : null}
      {isFolded ? <Fold lines={rest}><strong>{fits === 1 ? "1 wish fits" : `${fits} wishes fit`}</strong></Fold> : null}
    </Part>
  );
}

function Fold({ children, lines }: { children: ReactNode; lines: MatchLine[] }) {
  return (
    <details className={styles.fold}>
      <summary>{children}<Icon name="chevron-down" size={20} /></summary>
      <MatchList lines={lines} reader="SELLER" />
    </details>
  );
}

/** What the comparison above does not name: the rooms, while the home is a piece of land, and extras of which it has none. */
export function OtherWishes({ buyer }: { buyer: BuyerFacts }) {
  const { home } = useCurrentPage();
  return <LooksFor buyer={buyer} level={1} named={home?.lines.map(({ key }) => key)} />;
}

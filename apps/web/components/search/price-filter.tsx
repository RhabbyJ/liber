"use client";

import { LIMITS } from "@liber/validators";
import { useMemo, useState } from "react";
import { countOf, money, shortMoney } from "../../lib/format";
import { nearestStop, PRICE_STOPS } from "../../lib/price-stops";
import { buyersByPrice } from "../../lib/search-curve";
import { isFiltered } from "../../lib/search-words";
import { Field, NumberInput } from "../ui/form";
import { FilterMenu } from "./filter-menu";
import { PriceBars } from "./price-bars";
import styles from "./price-filter.module.css";
import { useSearch } from "./search-context";
import { AS_IT_IS, useDraft } from "./use-draft";

/** What the home costs, over how many buyers can pay that. */
export function PriceFilter() {
  const { change, facts, query } = useSearch();
  return (
    <FilterMenu label="Price" onReset={() => change({ price: null })} set={query.price !== null} value={query.price === "any" ? "Any price" : facts.price && shortMoney(facts.price)}>
      <Price />
    </FilterMenu>
  );
}

function Price() {
  const { answer, bars, current, facts, say } = useSearch();
  const { draft, set } = useDraft(facts.price, { ...AS_IT_IS, say: (price) => say({ price }) });
  const curve = answer?.curve;
  const buyers = useMemo(() => buyersByPrice(curve ?? []), [curve]);
  const [over, setOver] = useState<number | null>(null);
  // The bars know every stop. For a price between two of them only the server does.
  const price = over ?? draft;
  const count = price === null ? null
    : PRICE_STOPS.includes(price) ? bars ? buyers[PRICE_STOPS.indexOf(price)]! : null
      : price === facts.price && current ? answer!.total : null;
  return (
    <div className={styles.price}>
      <p className={styles.said}><Said best={best(buyers)} count={count} price={price} /></p>
      <PriceBars
        buyers={buyers}
        isOld={!bars}
        label="Home price"
        onBar={(value) => set(value, 0)}
        onOver={setOver}
        onSlide={(value) => set(value, 250)}
        over={over}
        price={draft}
        text={(value) => { const stop = nearestStop(PRICE_STOPS, value); return `${money(PRICE_STOPS[stop]!)}${bars ? `, ${countOf(buyers[stop]!, "buyer")}` : ""}`; }}
      />
      <Field label="Home price" name="price">
        <NumberInput enterKeyHint="done" maxDigits={9} money onValue={(value) => set(value ? Math.min(value, LIMITS.price) : null, 500)} placeholder="Any price" value={draft} />
      </Field>
    </div>
  );
}

/** The highest price that as many buyers as possible can pay. */
function best(buyers: number[]) {
  const count = Math.max(...buyers.slice(1));
  return count > 0 ? { count, price: PRICE_STOPS[buyers.lastIndexOf(count)]! } : null;
}

/** The numbers count only who fits in everything else, so the sentence says that. */
function Said({ best: top, count, price }: { best: { count: number; price: number } | null; count: number | null; price: number | null }) {
  const { bars, failed, home, query } = useSearch();
  const what = home ? "your home" : isFiltered({ ...query, price: null }) ? "your filters" : null;
  const buyers = (many: number) => <><strong>{countOf(many, "buyer")}</strong>{what ? ` who ${many === 1 ? "fits" : "fit"} ${what}` : ""}</>;
  if (failed && (price === null ? !bars : count === null)) return failed;
  if (price === null) {
    if (!bars) return <>Looking for buyers.</>;
    return top ? <>Demand is highest at <strong>{money(top.price)}</strong>: {buyers(top.count)} can pay it.</> : <>No buyers to compare prices with.</>;
  }
  if (count === null) return <>Looking for budgets that include <strong>{money(price)}</strong>.</>;
  return <>{count ? buyers(count) : `No buyer${what ? ` who fits ${what}` : ""}`} can pay <strong>{money(price)}</strong>.</>;
}

"use client";

import {
  BADGES, EMPTY_SEARCH, FINANCING, hasFact, HOME_CONDITIONS, HOME_FEATURES, LIMITS, lotAsTyped, readLot, type Badge, type Financing, type HomeCondition,
  type HomeFeature, type SearchQuery, type Timeline,
} from "@liber/validators";
import { useState, type ComponentProps } from "react";
import { filterTexts, isSet, MORE_KEYS, NOT_INVITED } from "../../lib/search-words";
import { Chips, Field, Input, NumberInput, Segments } from "../ui/form";
import { FilterMenu } from "./filter-menu";
import styles from "./more-filter.module.css";
import { useSearch } from "./search-context";
import { Types } from "./type-filter";
import { AS_IT_IS, useDraft } from "./use-draft";

const CONDITIONS = [{ label: "Any", value: "" }, ...HOME_CONDITIONS];
const SOON = [{ label: "Any time", value: "" }, { label: "Now", value: "ASAP" }, { label: "3 months", value: "THREE_MONTHS" }, { label: "6 months", value: "SIX_MONTHS" }, { label: "A year", value: "YEAR" }];
const INVITED = [{ label: "Everybody", value: "" }, { label: NOT_INVITED, value: "no" }];

/** Everything that is asked less often. `withType`: there is no room for the home type beside the other buttons. */
export function MoreFilter({ withType = false }: { withType?: boolean }) {
  const { change, facts, query, say, viewer } = useSearch();
  const keys = withType ? (["type", ...MORE_KEYS] as const) : MORE_KEYS;
  const set = keys.filter((key) => isSet(query, key));
  const only = { ...EMPTY_SEARCH, ...Object.fromEntries(set.map((key) => [key, query[key]])) } as SearchQuery;
  const [first] = filterTexts(only);
  const [hasLot, hasRooms] = [hasFact(facts.type, "lot"), hasFact(facts.type, "size")];
  return (
    <FilterMenu
      label="More"
      onReset={() => change(Object.fromEntries(keys.map((key) => [key, EMPTY_SEARCH[key]])))}
      set={set.length > 0}
      value={!set.length ? null : set.length === 1 && first && first.length <= 22 ? first : <>More <span className="count">{set.length}</span></>}
      wide
    >
      <section className={styles.group}>
        <h3>The home</h3>
        {withType ? <Types /> : null}
        <div className={styles.numbers}>
          {hasRooms ? <Size /> : null}
          {hasLot ? <Written help="Try 7,500 sqft or 0.25 acre" label="Lot" onValue={(lot) => say({ lot })} placeholder="sqft or acres" value={facts.lotSize} {...LOT} /> : null}
          {hasRooms ? <Written help={YEARS} inputMode="numeric" label="Year built" maxLength={4} onValue={(year) => say({ year })} value={facts.yearBuilt} {...YEAR} /> : null}
        </div>
        {hasRooms ? (
          <>
            <Field group label="Condition" name="condition">
              <Segments block onValue={(value) => say({ condition: (value || null) as HomeCondition | null })} options={CONDITIONS} value={facts.condition ?? ""} />
            </Field>
            <Field group label="Features" name="features">
              <Chips onValue={(value) => say({ features: value as HomeFeature[] })} options={[...HOME_FEATURES]} value={facts.features} />
            </Field>
          </>
        ) : null}
      </section>
      <section className={styles.group}>
        <h3>The buyer</h3>
        <Field group label="Checked by LiberDoor" name="badges">
          <Chips onValue={(value) => change({ badges: value as Badge[] })} options={[...BADGES]} value={query.badges} />
        </Field>
        {viewer.full ? (
          <>
            <Field group label="Pays with" name="financing">
              <Chips onValue={(value) => change({ financing: value as Financing[] })} options={[...FINANCING]} value={query.financing} />
            </Field>
            <Field group label="Wants to buy within" name="within">
              <Segments block onValue={(value) => change({ within: (value || null) as Timeline | null })} options={SOON} value={query.within ?? ""} />
            </Field>
            <Field group label="Your invites" name="invited">
              <Segments block onValue={(value) => change({ invited: value === "no" ? "no" : null })} options={INVITED} value={query.invited ?? ""} />
            </Field>
          </>
        ) : null}
      </section>
    </FilterMenu>
  );
}

function Size() {
  const { facts, say } = useSearch();
  const { draft, set } = useDraft(facts.squareFeet, { ...AS_IT_IS, say: (size) => say({ size }) });
  return (
    <Field label="Size" name="size">
      <NumberInput enterKeyHint="done" maxDigits={6} onValue={(size) => set(size ? Math.min(size, LIMITS.feet) : null, 500)} unit="sqft" value={draft} />
    </Field>
  );
}

const within = (value: number, { max, min }: { max: number; min: number }) => value >= min && value <= max;
/** "7,500", "1/4 acre" */
const LOT = {
  read: (text: string) => { const lot = readLot(text); return lot === null || within(lot, { max: LIMITS.lot, min: 1 }) ? lot : undefined; },
  write: (lot: number | null) => { const { text, unit } = lotAsTyped(lot); return text && `${text} ${text === "1" ? "acre" : unit}`; },
};
const YEAR = {
  read: (text: string) => (!text.trim() ? null : /^\d{4}$/.test(text.trim()) && within(Number(text), LIMITS.year) ? Number(text) : undefined),
  write: (year: number | null) => String(year ?? ""),
};
const YEARS = `Between ${LIMITS.year.min} and ${LIMITS.year.max}`;

/** A number the way people write it. What makes no sense is said once they leave the box, press Enter or cannot type any more. */
function Written({ help, label, maxLength, onValue, read, value, write, ...input }: {
  help: string;
  label: string;
  onValue: (value: number | null) => void;
  read: (text: string) => number | null | undefined;
  value: number | null;
  write: (value: number | null) => string;
} & Pick<ComponentProps<"input">, "inputMode" | "maxLength" | "placeholder">) {
  const { draft, set } = useDraft(value, { read, say: onValue, write });
  const [done, setDone] = useState(false);
  const meant = read(draft);
  return (
    <Field error={meant === undefined && (done || draft.length === maxLength) ? help : undefined} label={label} name={label}>
      <Input
        {...input}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={maxLength}
        onBlur={() => {
          setDone(true);
          // Says how a number without a unit was understood.
          if (meant !== undefined && /\d$/.test(draft)) set(write(meant), 0);
        }}
        onChange={({ target }) => { setDone(false); set(target.value, 500); }}
        onKeyDown={({ key }) => { if (key === "Enter") setDone(true); }}
        value={draft}
      />
    </Field>
  );
}

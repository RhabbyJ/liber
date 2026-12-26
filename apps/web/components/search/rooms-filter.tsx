"use client";

import { hasFact } from "@liber/validators";
import { roomsText } from "../../lib/search-words";
import { Field, Segments } from "../ui/form";
import { FilterMenu } from "./filter-menu";
import styles from "./rooms-filter.module.css";
import { useSearch } from "./search-context";

const ANY = { label: "Any", value: "" };
const steps = (values: number[], last: number) => [...values.map((value) => ({ label: String(value), value: String(value) })), { label: `${last}+`, value: String(last) }];
const BEDS = [ANY, { label: "Studio", value: "0" }, ...steps([1, 2, 3, 4, 5], 6)];
const BATHS = [ANY, ...steps([1, 1.5, 2, 2.5, 3, 3.5], 4)];
const step = (value: number | null, last: number) => (value === null ? "" : String(Math.min(value, last)));
const read = (value: string) => (value === "" ? null : Number(value));

/** How many rooms the home has. Buyers who want more do not fit. */
export function RoomsFilter() {
  const { change, facts, query, say } = useSearch();
  if (!hasFact(facts.type, "beds")) return null;
  const { baths, beds } = facts;
  const anything = query.beds === "any" && query.baths === "any" ? "Any beds & baths" : null;
  return (
    <FilterMenu
      label="Beds & baths"
      onReset={() => change({ baths: null, beds: null })}
      set={query.beds !== null || query.baths !== null}
      value={roomsText(beds, baths) || anything}
      wide
    >
      <div className={`stack ${styles.steps}`}>
        <Field group label="Beds in your home" name="beds"><Segments block onValue={(value) => say({ beds: read(value) })} options={BEDS} value={step(beds, 6)} /></Field>
        <Field group label="Baths in your home" name="baths"><Segments block onValue={(value) => say({ baths: read(value) })} options={BATHS} value={step(baths, 4)} /></Field>
      </div>
    </FilterMenu>
  );
}

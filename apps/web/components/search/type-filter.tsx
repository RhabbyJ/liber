"use client";

import { HOME_TYPES, labelOf, type HomeType } from "@liber/validators";
import { useId } from "react";
import { Icon, type IconName } from "../icon";
import { FilterMenu } from "./filter-menu";
import { useSearch } from "./search-context";
import styles from "./type-filter.module.css";

const ICONS: Record<HomeType, IconName> = { CONDO: "condo", HOME: "home", LAND: "land", MANUFACTURED: "manufactured", TOWNHOUSE: "townhouse" };

/** What kind of home it is. */
export function TypeFilter() {
  const { change, facts, query } = useSearch();
  return (
    <FilterMenu label="Home type" onReset={() => change({ type: null })} set={query.type !== null} value={query.type === "any" ? "Any type" : labelOf(HOME_TYPES, facts.type)}>
      <Types />
    </FilterMenu>
  );
}

export function Types() {
  const { facts, say } = useSearch();
  const name = useId();
  return (
    <div aria-label="Home type" className={styles.types} role="radiogroup">
      {[{ label: "Any", value: null }, ...HOME_TYPES].map(({ label, value }) => (
        <label className={styles.type} key={label}>
          <input checked={facts.type === value} name={name} onChange={() => say({ type: value })} type="radio" />
          <Icon name={value ? ICONS[value] : "grid"} size={22} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

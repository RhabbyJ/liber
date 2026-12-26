"use client";

import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { findsHome } from "../../lib/property-find";
import { Icon } from "../icon";
import { useRefocus } from "../saved/use-refocus";
import styles from "./home-card.module.css";

/** From here on nobody finds a home by scrolling. */
const MANY = 10;

type Item = { address: string; card: ReactNode; id: string };

/** The cards of a seller's homes. When one leaves the list, the keyboard goes on with the next. What is looked for stays here: an address does not belong into the one of a page. */
export function HomeList({ homes }: { homes: Item[] }) {
  const [typed, setTyped] = useState("");
  const asked = useDeferredValue(typed);
  const shown = useMemo(() => {
    const finds = findsHome(asked);
    return homes.length < MANY ? homes : homes.filter(({ address }) => finds(address));
  }, [asked, homes]);
  const ids = useMemo(() => shown.map(({ id }) => id), [shown]);
  const { list } = useRefocus<HTMLDivElement>(ids);
  return (
    <div className="stack">
      {homes.length < MANY ? null : (
        <div className={`input-group ${styles.find}`}>
          <Icon name="search" size={20} />
          <input aria-label="Find a home" autoComplete="off" className="input" enterKeyHint="search" onChange={({ target }) => setTyped(target.value)} placeholder="Find a home" type="search" value={typed} />
        </div>
      )}
      {shown.length ? <div {...list} className={styles.list}>{shown.map(({ card }) => card)}</div> : <p className="soft">No home here has this address.</p>}
      <span aria-live="polite" className="visually-hidden">{asked.trim() ? `${shown.length} of ${homes.length} homes` : ""}</span>
    </div>
  );
}

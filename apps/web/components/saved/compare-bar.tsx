"use client";

import Link from "next/link";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import styles from "./compare-bar.module.css";
import { compareHref, MOST_COMPARED, type SavedView } from "./saved-address";
import { useRefocus } from "./use-refocus";

/** At the bottom while buyers are being chosen: who is in, and the way on once there are two. */
export function CompareBar({ buyers, onChange, view }: { buyers: Pick<BuyerCardFacts, "id" | "person">[]; onChange: (ids: string[]) => void; view: SavedView }) {
  const ids = buyers.map(({ id }) => id);
  const enough = buyers.length > 1;
  const { list } = useRefocus<HTMLUListElement>(ids);
  return (
    <section aria-label="Compare" className={`action-bar ${styles.bar}`}>
      <ul {...list} className={styles.chosen}>
        {buyers.map(({ id, person }) => (
          <li data-id={id} key={id}>
            <button aria-label={`Take ${person.name} out`} className={styles.one} onClick={() => onChange(ids.filter((one) => one !== id))} type="button">
              <Avatar person={person} size={32} /><span className={styles.name}>{person.name}</span><Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <span aria-live="polite" className={`meta ${styles.hint}`} data-quiet={enough ? "" : undefined} id="compare-hint">
        {!enough ? "Choose one more" : buyers.length < MOST_COMPARED ? "Up to four" : "Four at a time"}
      </span>
      {enough
        ? <Link className="button" href={compareHref(ids, view)}>Compare</Link>
        : <button aria-describedby="compare-hint" className="button" disabled type="button">Compare</button>}
    </section>
  );
}

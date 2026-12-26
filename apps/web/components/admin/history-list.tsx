import Link from "next/link";
import { clock, date } from "../../lib/format";
import type { HistoryEntry } from "../../server/admin/history";
import styles from "./history-list.module.css";

const Thing = ({ thing: { href, name } }: { thing: HistoryEntry["by"] }) => (href ? <Link href={href}>{name}</Link> : <strong>{name}</strong>);

/** One sentence for each decision, newest first. `days`: they are of different days, so each one says its date. `card`: on a white card of their own. */
export function HistoryList({ card = false, days = false, entries }: { card?: boolean; days?: boolean; entries: HistoryEntry[] }) {
  return (
    <ul className={styles.list} data-card={card ? "" : undefined} data-days={days ? "" : undefined}>
      {entries.map(({ after, at, before, by, id, it, note }) => (
        <li key={id}>
          <div>
            <p><Thing thing={by} /> {before}{it ? <Thing thing={it} /> : null}{after}</p>
            {note ? <p className="meta">{note}</p> : null}
          </div>
          <time className="meta" dateTime={at}>{days ? `${date(at)}, ` : ""}{clock(at)}</time>
        </li>
      ))}
    </ul>
  );
}

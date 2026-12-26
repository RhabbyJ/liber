import { clock, countOf, date, dayKey } from "../../lib/format";
import type { ReportLine } from "../../server/admin/report-case";
import styles from "./excerpt.module.css";

/** A piece of a chat as it was kept, the way the two of them saw it, with the message that was reported. */
export function Excerpt({ earlier, lines, reported, reporter }: {
  /** How many messages came before the first one here. */
  earlier: number;
  lines: ReportLine[];
  reported: string;
  reporter: string;
}) {
  return (
    <ol className={styles.lines}>
      {earlier ? <li className={styles.day}>{countOf(earlier, "earlier message isn't", "earlier messages aren't")} shown</li> : null}
      {lines.map(({ at, body, by, id, reported: isIt }, index) => {
        const before = lines[index - 1];
        const newDay = !before || dayKey(before.at) !== dayKey(at);
        return (
          <li data-by={by} data-reported={isIt ? "" : undefined} key={id}>
            {newDay ? <span className={styles.day}>{date(at)}</span> : null}
            {newDay || before.by !== by ? <span className={styles.name}>{by === "REPORTED" ? reported : reporter}</span> : null}
            <span className={styles.words}>{body}</span>
            <span className={styles.time}>{isIt ? <strong>Reported</strong> : null}<time dateTime={at}>{clock(at)}</time></span>
          </li>
        );
      })}
    </ol>
  );
}

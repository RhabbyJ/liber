import { fitCount, markOf, missText, type MatchLine } from "../../lib/match";
import { Icon } from "../icon";
import styles from "./match-list.module.css";

/** How a home and a buyer's wishes compare, line by line. `reader` decides whose side the words take. */
export function MatchList({ lines, reader }: { lines: MatchLine[]; reader: "BUYER" | "SELLER" }) {
  if (!lines.length) return null;
  return (
    <table className={styles.table}>
      <caption className="visually-hidden">{reader === "BUYER" ? "Your wishes and this home" : "The buyer's wishes and your home"}</caption>
      <thead className="visually-hidden">
        <tr><th scope="col">What</th><th scope="col">{reader === "BUYER" ? "You want" : "They want"}</th><th scope="col">{reader === "BUYER" ? "This home" : "Your home"}</th></tr>
      </thead>
      <tbody>
        {lines.map((line) => {
          const { home, key, label, wish } = line;
          const mark = markOf(line);
          const off = key === "budget" ? missText(line, reader) : null;
          return (
            <tr data-mark={mark?.icon} data-silent={home ? undefined : ""} key={key}>
              <th scope="row">
                {mark ? <Icon name={mark.icon} size={18} /> : null}{label}{mark?.words ? <span className="visually-hidden">: {mark.words}</span> : null}
              </th>
              <td>{wish}</td>
              <td>{home || "Not stated"}{off ? <span className={styles.off}>{off}</span> : null}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The same as a small bar: a piece for every wish, green for the ones that fit. The headline beside it says it in words. */
export function FitBar({ lines }: { lines: MatchLine[] }) {
  const { fits, unknown, wishes } = fitCount(lines);
  return wishes ? (
    <span aria-hidden="true" className={styles.bar}>
      {Array.from({ length: wishes }, (_, index) => <span data-fit={index < fits ? "yes" : index < fits + unknown ? "unknown" : undefined} key={index} />)}
    </span>
  ) : null;
}

/** "Fits every wish", "Fits 5 of 8 wishes", "Fits 7 of 8 wishes, 1 not stated" */
export function matchHeadline(lines: MatchLine[]) {
  const { fits, unknown, wishes } = fitCount(lines);
  if (!wishes) return "";
  if (fits === wishes) return "Fits every wish";
  if (unknown === wishes) return "Not enough stated to compare";
  return `Fits ${fits} of ${wishes} wishes${fits + unknown === wishes ? `, ${unknown}\u00a0not\u00a0stated` : ""}`;
}

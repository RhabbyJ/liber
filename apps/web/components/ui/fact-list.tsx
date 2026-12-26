import type { Fact } from "../../lib/home-text";
import { Icon } from "../icon";
import styles from "./fact-list.module.css";

/** Facts of a home or wishes of a buyer: icon, label, value, in as many columns as fit. */
export function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className={styles.list}>
      {facts.map(({ icon, key, label, value }) => (
        <div className={styles.fact} key={key}>
          <dt><Icon name={icon} size={20} /><span>{label}</span></dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const UNITS: Record<string, string> = { ba: "baths", bd: "bed", bds: "beds" };

/** The same parts beside the price of a home's or a buyer's own page, as Zillow and Redfin set them: the count large, what it counts below. */
export function Stats({ parts }: { parts: string[] }) {
  if (!parts.length) return null;
  return (
    <p className={styles.stats}>
      {parts.map((part) => {
        const [count, ...unit] = part.split(" ");
        const name = unit.join(" ");
        return <span key={part}><b>{count}</b> {count === "1" && name === "ba" ? "bath" : UNITS[name] ?? name}</span>;
      })}
    </p>
  );
}

/** "3" of "3 bds", "1,500+" of "1,500+ sqft" */
const COUNT = /^[\d.,]+\+?(?= (?:bds?|ba|sqft)\b)/;

/** The parts of a facts line as Zillow writes them, with thin bars between them and bold counts: "3 bds | 2 ba | 1,600 sqft". */
export function Counts({ className, parts }: { className?: string; parts: string[] }) {
  if (!parts.length) return null;
  return (
    <span className={`${styles.counts} ${className ?? ""}`}>
      {parts.map((part) => {
        const count = COUNT.exec(part)?.[0];
        return <span key={part}>{count ? <><b>{count}</b>{part.slice(count.length)}</> : part}</span>;
      })}
    </span>
  );
}

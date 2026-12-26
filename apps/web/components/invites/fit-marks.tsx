import type { MatchLine } from "../../lib/match";
import { Icon } from "../icon";
import styles from "./fit-marks.module.css";

/** Wishes that a home misses or says nothing about, one mark for each. */
export function FitMarks({ className = "", label, lines }: { className?: string; label: string; lines: MatchLine[] }) {
  return (
    <ul aria-label={label} className={`${styles.marks} ${className}`}>
      {lines.map(({ key, label: wish, result }) => (
        <li data-result={result} key={key}>
          <Icon name={result === "misses" ? "close" : "minus"} size={18} />{wish}{result === "unknown" ? <span className="visually-hidden"> not stated</span> : null}
        </li>
      ))}
    </ul>
  );
}

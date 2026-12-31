import type { LoiKey } from "@liber/validators/src/loi-terms";
import type { ReactNode } from "react";
import { Explained } from "../ui/explained";
import { isText, type LoiRow, type SellerRow } from "./fields";
import styles from "./letter.module.css";

// How a letter looks, line by line. The page renders these on the server, the editor in the browser.

/** Longer words, like most addresses, would break beside their label on a phone. */
const WORD = { note: 16, value: 14 };
const longestIn = (text = "") => Math.max(...text.split(/\s/).map(({ length }) => length));

export function LetterPart({ children, className = "", title }: { children: ReactNode; className?: string; title: string }) {
  return (
    <section className={`section ${styles.part} ${className}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function LetterLines({ children }: { children: ReactNode }) {
  return <dl className={styles.lines}>{children}</dl>;
}

/** One of the letter's own lines, or one that only stands beside them. */
type ReadRow = Omit<LoiRow, "changed" | "key"> & { changed?: boolean; key: LoiKey | SellerRow["key"] };
const PEOPLE: ReadRow["key"][] = ["agent", "buyerContact", "escrowCompany", "lender", "sellerContact", "titleCompany"];

/** Somebody's details, with the address one can write to and the number one can call. */
function Reachable({ text }: { text: string }) {
  return text.split(" · ").map((part, index) => {
    const href = /^[^\s@]+@[^\s@]+$/.test(part) ? `mailto:${part}` : /^[+(\d][\d\s().-]{6,}$/.test(part) ? `tel:${part.replace(/[^+\d]/g, "")}` : null;
    return <span key={index}>{index ? " · " : null}{href ? <a href={href}>{part}</a> : part}</span>;
  });
}

/** What it is about, and beside it the answer. A change is marked, and says what stood there before. */
export function LetterLine({ about, children, end, row: { changed, key, label, note, value, was } }: {
  /** What the line means, for whoever presses its name. */
  about?: string;
  /** Something more under the answer. */
  children?: ReactNode;
  /** What one can do with the line. */
  end?: ReactNode;
  row: ReadRow;
}) {
  const people = PEOPLE.includes(key);
  const long = isText(value);
  const under = long || longestIn(value) > WORD.value || longestIn(note) > WORD.note;
  return (
    <div className={styles.line} data-changed={changed ? "" : undefined} data-long={long ? "" : undefined} data-under={under ? "" : undefined}>
      <dt>{about ? <Explained label={label} text={about}>{label}</Explained> : label}{changed ? <span className="visually-hidden"> (changed)</span> : null}</dt>
      <dd>
        {value ? <span className={styles.value}>{people ? <Reachable text={value} /> : value}</span> : null}
        {note ? <span className={styles.note}>{people ? <Reachable text={note} /> : note}</span> : null}
        {was ? <span className={styles.note}>Before: {was}</span> : null}
        {children}
      </dd>
      {end ? <dd className={styles.end}>{end}</dd> : null}
    </div>
  );
}

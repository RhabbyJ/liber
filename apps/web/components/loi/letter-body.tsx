import Link from "next/link";
import type { ReactNode } from "react";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { aboutLine, openWords } from "./fields";
import { History } from "./history";
import { LetterLine, LetterLines, LetterPart } from "./letter-parts";
import styles from "./letter.module.css";
import { MoneyPanel } from "./money-panel";

export function Money({ letter, shown: { against, by, difference, price, sums } }: { letter: LetterView; shown: ShownVersion }) {
  const { home, letterId, own, role } = letter;
  return (
    <MoneyPanel
      access={{ homeId: home.id, letterId, own, price: Math.round(price * 100), role }} compared={difference && `${difference} than ${versionOf(letter, against, by)}`} sums={sums}
    />
  );
}

/** Every line, what is still open, and how it came to this. `children` stand above them. */
export function LetterBody({ children, letter, shown: { number, open, parts } }: { children?: ReactNode; letter: LetterView; shown: ShownVersion }) {
  return (
    <div className={styles.body}>
      {children}
      {parts.map(({ key, rows, title }) => {
        const lines = rows.filter((row) => row.key !== "price"); // it stands on top
        return lines.length ? <LetterPart key={key} title={title}><LetterLines>{lines.map((row) => <LetterLine about={aboutLine(row.key, letter.role)} key={row.key} row={row} />)}</LetterLines></LetterPart> : null;
      })}
      {open.length ? <LetterPart title="Not discussed yet">
        {openWords(open, letter.role === "SELLER" ? "You" : firstName(letter.other)).map((words) => <p className="soft" key={words}>{words}</p>)}
        {letter.role === "SELLER" && open.includes("death") && letter.deal.kind === "open" ? <p className="soft">{letter.state === "mine" ? "You can say it in a counter, or " : "You can say it "}<Link className="link" href={`/messages/${letter.conversationId}`}>in the chat</Link>.</p> : null}
      </LetterPart> : null}
      <History letter={letter} shown={number} />
    </div>
  );
}

type Side = "them" | "you" | null;
/** "Maya's version". When the one that is held against it is from the same person: "your earlier version". */
export const versionOf = ({ other }: Pick<LetterView, "other">, by: Side, next: Side) =>
  `${by === "them" ? `${firstName(other)}'s` : "your"} ${by === next ? "earlier " : ""}version`;

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { exactMoney } from "../../lib/format";
import type { ListedLetter } from "../../server/loi/list";
import { Badges } from "../buyer/badges";
import { Avatar } from "../ui/avatar";
import styles from "./compare-letters.module.css";
import { Standing } from "./standing";
import { signed, SUM_LABEL } from "./sums";

type Cell = {
  /** Something that is there for one letter and not for another, and is no reason to call the line different. */
  extra?: ReactNode;
  note?: string;
  value: string;
};
type Row = { cells: Cell[]; label: string; strong?: boolean };

/** Every letter for one home, a column each. Lines on which they agree step back. */
export function CompareLetters({ letters }: { letters: ListedLetter[] }) {
  const rows = rowsOf(letters);
  return (
    <div className={styles.compare} style={{ "--letters": letters.length } as CSSProperties}>
      <div className={styles.box}>
        <table role="table">
          <caption className="visually-hidden">The letters for {letters[0]!.home.name}, side by side</caption>
          <thead>
            <tr role="row">
              <th className={styles.corner} role="columnheader" scope="col"><span className="visually-hidden">What</span></th>
              {letters.map((letter) => <Head key={letter.id} letter={letter} />)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ cells, label, strong }) => (
              <tr data-same={cells.every(({ note, value }) => value === cells[0]!.value && note === cells[0]!.note) ? "" : undefined} data-strong={strong ? "" : undefined} key={label} role="row">
                <th role="rowheader" scope="row"><span>{label}</span></th>
                {cells.map(({ extra, note, value }, index) => <td key={letters[index]!.id} role="cell"><span>{value}</span>{note ? <span className="meta">{note}</span> : null}{extra}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {letters.some(({ cash, complete }) => cash !== null && !complete) ? <p className="fine">Costs that nobody knows yet are not counted.</p> : null}
    </div>
  );
}

function Head({ letter }: { letter: ListedLetter }) {
  const { href, other, turn } = letter;
  const answer = turn === "you";
  return (
    <th className={styles.head} role="columnheader" scope="col">
      <span className={styles.who}><Avatar person={other} size={32} /><span>{other.name}</span></span>
      <Standing className={styles.standing} letter={answer ? { ...letter, label: "Your turn" } : letter} />
      <Link aria-label={`${answer ? "Answer" : "Open"} the LOI from ${other.name}`} className="button secondary sm" href={href}>{answer ? "Answer" : "Open"}</Link>
    </th>
  );
}

function rowsOf(letters: ListedLetter[]): Row[] {
  const row = (label: string, cell: (letter: ListedLetter) => Cell, strong = false): Row => ({ cells: letters.map(cell), label, strong });
  const plain = (label: string, value: (glance: ListedLetter["glance"]) => string) => row(label, ({ glance }) => ({ value: value(glance) }));
  return [
    row("Price", ({ home, price }) => ({ note: price && home.price ? toAsking(price - home.price) : undefined, value: price === null ? "Not said" : exactMoney(price) }), true),
    row(SUM_LABEL.SELLER, ({ beside, cash }) => ({ note: beside.join("\n") || undefined, value: cash === null ? "Not worked out" : signed(cash * 100) }), true),
    row("Financing", ({ badges, glance }) => ({ extra: <Badges badges={badges} />, value: glance.paying })),
    plain("Closing", ({ closing }) => closing ?? "Not said"),
    plain("Contingencies", ({ contingencies }) => contingencies.join("\n") || "None"),
    // Rare terms only take up room where somebody asks for them.
    ...(letters.some(({ glance }) => glance.condition) ? [plain("Conditions", ({ condition }) => condition ?? "None")] : []),
    ...(letters.some(({ glance }) => glance.credit) ? [plain("Seller credit", ({ credit }) => credit ?? "None")] : []),
    ...(letters.some(({ glance }) => glance.possession) ? [plain("Possession", ({ possession }) => possession ?? "At closing")] : []),
  ];
}

const toAsking = (apart: number) => (apart ? `${exactMoney(Math.abs(apart))} ${apart > 0 ? "above" : "below"} asking` : "Your asking price");

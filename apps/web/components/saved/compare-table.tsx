"use client";

import { useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Icon } from "../icon";
import { PanelLink } from "../ui/panel-link";
import styles from "./compare-table.module.css";
import { useRefocus } from "./use-refocus";

export type CompareCell = {
  /** The sign before it, and what that says to whoever cannot see it. */
  mark?: { icon: "check" | "close" | "minus"; words: string };
  /** Under it, smaller: "No garage or yard". */
  more?: string;
  text: string;
};
export type CompareRow = {
  /** One for each column. */
  cells: CompareCell[];
  /** What is the same for all of them steps back. */
  differs: boolean;
  key: string;
  label: string;
  /** Beside the label: what all of them are compared with, "3 beds". */
  measure?: string;
};
type CompareColumn = {
  /** One small button. */
  action?: ReactNode;
  href: string;
  id: string;
  name: string;
  /** Under the name, when the name alone is not enough. */
  note?: string;
  /** Large, in the first row, which scrolls away: the photo of a home. */
  photo?: ReactNode;
  /** Small, beside the name. */
  picture?: ReactNode;
};

/**
 * Two to four of a kind side by side. The names are a second box that follows the rows sideways, so that they can stay at
 * the top of the page.
 */
export function CompareTable({ caption, columns, onOpen, onTakeOut, rows, sum, waiting = false }: {
  /** What it is about, for whoever cannot see it. */
  caption: string;
  columns: CompareColumn[];
  /** Somebody is opening one of them. */
  onOpen?: () => void;
  onTakeOut?: (id: string) => void;
  rows: CompareRow[];
  /** What it comes down to, before everything else. */
  sum?: CompareRow;
  /** Other rows are on their way. */
  waiting?: boolean;
}) {
  const key = columns.map(({ id }) => id).join();
  const { list } = useRefocus<HTMLUListElement>(useMemo(() => key.split(","), [key]));
  const body = useRef<HTMLDivElement>(null);
  const alone = columns.length === 1;
  return (
    <div className={styles.table} style={{ "--count": columns.length } as CSSProperties}>
      <ul {...list} className={styles.head} onClickCapture={onOpen} onScroll={() => follow(list.ref, body)}>
        {columns.map(({ action, href, id, name, note, picture }) => (
          <li data-id={id} key={id}>
            <PanelLink className={styles.who} href={href}>{picture}<span>{name}{note ? <small className="fine">{note}</small> : null}</span></PanelLink>
            {action}
            {onTakeOut && !alone
              ? <button aria-label={`Take ${name} out`} className={`icon-button ${styles.out}`} onClick={() => onTakeOut(id)} type="button"><Icon name="close" size={18} /></button> : null}
          </li>
        ))}
      </ul>
      <div aria-busy={waiting} className={styles.box} onScroll={() => follow(body, list.ref)} ref={body}>
        <table role="table">
          <caption className="visually-hidden">{caption}</caption>
          <thead className="visually-hidden">
            <tr role="row"><th role="columnheader" scope="col">What</th>{columns.map(({ id, name }) => <th key={id} role="columnheader" scope="col">{name}</th>)}</tr>
          </thead>
          <tbody>
            {columns.some(({ photo }) => photo) ? (
              <tr className={styles.photos} role="row">
                <th role="rowheader" scope="row"><span className="visually-hidden">Photo</span></th>
                {columns.map(({ id, photo }) => <td key={id} role="cell">{photo}</td>)}
              </tr>
            ) : null}
            {[...(sum ? [sum] : []), ...rows].map((row) => (
              <tr className={row === sum ? styles.sum : undefined} data-same={row.differs || row === sum || alone ? undefined : ""} key={row.key} role="row">
                <th role="rowheader" scope="row"><span>{row.label}{row.measure ? <small><span className="visually-hidden">, compared with: </span>{row.measure}</small> : null}</span></th>
                {row.cells.map((cell, index) => <Cell cell={cell} key={columns[index]!.id} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Littlerock/Juniper Hills" may only break after the stroke, not in the middle of a word. */
function Cell({ cell: { mark, more, text } }: { cell: CompareCell }) {
  return (
    <td data-mark={mark?.icon} role="cell">
      {mark ? <Icon name={mark.icon} size={18} /> : null}
      <span>
        {text.replaceAll("/", "/\u200b")}
        {mark?.words ? <span className="visually-hidden">. {mark.words}</span> : null}
        {more ? <small><span className="visually-hidden">. </span>{more}</small> : null}
      </span>
    </td>
  );
}

function follow(one: RefObject<HTMLElement | null>, other: RefObject<HTMLElement | null>) {
  if (one.current && other.current && Math.abs(one.current.scrollLeft - other.current.scrollLeft) > 1) other.current.scrollLeft = one.current.scrollLeft;
}

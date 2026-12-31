"use client";

import { useState } from "react";
import { weekEnd } from "../../lib/admin-text";
import { money, number } from "../../lib/format";
import type { Numbers } from "../../server/admin/numbers";
import { Dialog, DialogBody } from "../ui/dialog";
import styles from "./numbers.module.css";

/** How LiberDoor goes: how many there are, and what the last seven days added. */
export function NumbersList(numbers: Numbers) {
  const [open, setOpen] = useState(false);
  const { groups, monthly } = numbers;
  return (
    <>
      {groups.map(({ measures, title }) => (
        <section className={styles.group} key={title}>
          <h3>{title}</h3>
          <dl>
            {measures.map(({ each, label, now, weeks }) => <Tile key={each} label={label} recent={weeks.at(-1)} text={number(now)} />)}
            {title === "Money" && monthly !== null ? <Tile label="A month from plans" text={money(monthly)} /> : null}
          </dl>
        </section>
      ))}
      <button aria-haspopup="dialog" className={`button ghost sm ${styles.all}`} onClick={() => setOpen(true)} type="button">Week by week</button>
      <Dialog onClose={() => setOpen(false)} open={open} title="Week by week" wide>
        <DialogBody><Table {...numbers} /></DialogBody>
      </Dialog>
    </>
  );
}

function Tile({ label, recent = 0, text }: { label: string; recent?: number; text: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd><strong>{text}</strong>{recent ? <span className="meta">{number(recent)} this week</span> : null}</dd>
    </div>
  );
}

/** What each week added. The one up to now stands out. A phone has room for four of them. */
function Table({ groups, weeks }: Numbers) {
  const early = (index: number) => (index < weeks.length - 4 ? "" : undefined);
  return (
    <table className={styles.table}>
      <thead><tr><th scope="col">Week ending</th>{weeks.map((week, index) => <th data-early={early(index)} key={week} scope="col">{weekEnd(week)}</th>)}</tr></thead>
      <tbody>
        {groups.flatMap(({ measures }) => measures).map(({ each, weeks: counts }) => (
          <tr key={each}>
            <th scope="row">{each}</th>
            {weeks.map((week, index) => <td data-early={early(index)} key={week}>{number(counts[index] ?? 0)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

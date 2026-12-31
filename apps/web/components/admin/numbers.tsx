"use client";

import { useState, type PointerEvent } from "react";
import { weekEnd, weekName } from "../../lib/admin-text";
import { number } from "../../lib/format";
import type { Measure, Numbers } from "../../server/admin/numbers";
import { Dialog, DialogBody } from "../ui/dialog";
import styles from "./numbers.module.css";

/** How LiberDoor goes: what there is, what the last seven days brought, and a small line for the weeks before. */
export function NumbersList({ measures, weeks }: Numbers) {
  const [open, setOpen] = useState(false);
  const there = measures.filter(({ now }) => now !== null);
  const happened = measures.filter(({ now }) => now === null);
  return (
    <>
      <ul className={styles.list}>{there.map((measure) => <Row key={measure.each} measure={measure} weeks={weeks} />)}</ul>
      <h3 className={styles.period}>Last 7 days</h3>
      <ul className={styles.list}>{happened.map((measure) => <Row key={measure.each} measure={measure} weeks={weeks} />)}</ul>
      <button aria-haspopup="dialog" className={`button ghost sm ${styles.all}`} onClick={() => setOpen(true)} type="button">Week by week</button>
      <Dialog onClose={() => setOpen(false)} open={open} title="Week by week" wide>
        <DialogBody><Table measures={measures} weeks={weeks} /></DialogBody>
      </Dialog>
    </>
  );
}

/** "9 new this week" for what adds up, "4 the week before" for what only happens. */
function change({ now, weeks }: Measure) {
  const [before, last] = [weeks.at(-2) ?? 0, weeks.at(-1) ?? 0];
  return now === null ? `${before ? number(before) : "None"} the week before` : `${last ? number(last) : "None"} new this week`;
}

function Row({ measure, weeks }: { measure: Measure; weeks: Numbers["weeks"] }) {
  const { label, now, weeks: counts } = measure;
  const [at, setAt] = useState<number | null>(null);
  const week = at === null ? undefined : weeks[at];
  return (
    <li className={styles.row}>
      <span className={styles.words}>
        <span>{label}</span>
        <span className="meta">{week ? weekName(week) : change(measure)}</span>
      </span>
      <Line at={at} counts={counts} onPoint={setAt} />
      <strong className={styles.number}>
        {at === null ? number(now ?? counts.at(-1) ?? 0) : number(counts[at] ?? 0)}
        {at !== null && now !== null ? <span className="visually-hidden"> new</span> : null}
      </strong>
    </li>
  );
}

const WIDTH = 88;
const HEIGHT = 32;
/** Room for the dot at the end and its ring. */
const EDGE = 6;

/** Eight weeks in one stroke. Pointing at a week shows its count in the row; the table has them all. */
function Line({ at, counts, onPoint }: { at: number | null; counts: number[]; onPoint: (at: number | null) => void }) {
  const most = Math.max(1, ...counts);
  const step = (WIDTH - 2 * EDGE) / Math.max(1, counts.length - 1);
  const points = counts.map((count, index) => ({ x: EDGE + index * step, y: HEIGHT - EDGE - (count / most) * (HEIGHT - 2 * EDGE) }));
  const path = (from: typeof points) => from.map(({ x, y }, index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const dot = points[at ?? points.length - 1];
  return (
    <svg
      aria-hidden="true"
      className={styles.line}
      height={HEIGHT}
      onPointerLeave={() => onPoint(null)}
      onPointerMove={({ clientX, currentTarget }: PointerEvent<SVGSVGElement>) => {
        const { left, width } = currentTarget.getBoundingClientRect();
        const place = Math.round((((clientX - left) / width) * WIDTH - EDGE) / step);
        onPoint(Math.min(counts.length - 1, Math.max(0, place)));
      }}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH}
    >
      <path d={path(points)} />
      <path data-latest="" d={path(points.slice(-2))} />
      {dot ? <circle cx={dot.x} cy={dot.y} r={4} /> : null}
    </svg>
  );
}

/** The same as numbers. The weeks run as in the lines, and the one up to now stands out. A phone has room for four of them. */
function Table({ measures, weeks }: Numbers) {
  const early = (index: number) => (index < weeks.length - 4 ? "" : undefined);
  return (
    <table className={styles.table}>
      <thead><tr><th scope="col">Week ending</th>{weeks.map((week, index) => <th data-early={early(index)} key={week.to} scope="col">{weekEnd(week)}</th>)}</tr></thead>
      <tbody>
        {measures.map(({ each, weeks: counts }) => (
          <tr key={each}>
            <th scope="row">{each}</th>
            {weeks.map((week, index) => <td data-early={early(index)} key={week.to}>{number(counts[index] ?? 0)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

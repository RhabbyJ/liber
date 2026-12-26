"use client";

import type { LoiOwnCosts, LoiRole } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { Icon } from "../icon";
import { wholeDollars } from "./fields";
import styles from "./money.module.css";
import { OwnCostsDialog } from "./own-costs";
import { usePayoff } from "./payoff";
import { signed, type Sums } from "./sums";

/** What somebody may add for themselves. It is saved with the home, by way of this letter. `price` in cents. */
export type OwnCostsAccess = { homeId: string; letterId: string; own: LoiOwnCosts; price: number | null; role: LoiRole };

/** What the letter comes to for whoever is looking at it, and how. Their own costs can be added; nobody else sees them. */
export function MoneyPanel({ access, compared, explained = false, sums: { after, beside, label, lines, notes, total } }: {
  access: OwnCostsAccess;
  /** "$4,000 more than your version" */
  compared?: string | null;
  /** Every line is there from the start. */
  explained?: boolean;
  sums: Sums;
}) {
  const [open, setOpen] = useState(false);
  const payoff = usePayoff(access.homeId);
  const left = payoff && total !== null ? total - wholeDollars(payoff) : null;
  return (
    <div className={styles.money}>
      <div>
        <p className="soft">{label}</p>
        <p aria-live="polite" className={styles.total}>{total === null ? "Not worked out" : signed(total)}</p>
        {beside.map((words) => <p className="meta" key={words}>{words}</p>)}
        {compared ? <p className="meta">{compared}</p> : null}
      </div>
      {payoff && left !== null ? (
        <div>
          <dl className={styles.lines}>
            <div><dt>Loan payoff</dt><dd>{signed(-wholeDollars(payoff))}</dd></div>
            <div className={styles.rest}><dt>After paying off your loan</dt><dd>{signed(left)}</dd></div>
          </dl>
          {left < 0 ? <p className="meta">You would have to bring {signed(-left)}.</p> : null}
        </div>
      ) : null}
      {lines.length ? (
        <details className={styles.how} open={explained}>
          <summary>How this is calculated<Icon name="chevron-down" size={18} /></summary>
          <dl className={styles.lines}>
            {lines.map(({ cents, key, label: name, note }) => (
              <div key={key}><dt>{name}{note ? <span className="fine">{note}</span> : null}</dt><dd>{cents === null ? "?" : signed(cents)}</dd></div>
            ))}
          </dl>
          {[...after, ...notes].map((sentence) => <p className="fine" key={sentence}>{sentence}</p>)}
        </details>
      ) : notes.map((sentence) => <p className="fine" key={sentence}>{sentence}</p>)}
      {total !== null ? (
        <>
          <button aria-haspopup="dialog" className={`link ${styles.own}`} onClick={() => setOpen(true)} type="button">
            {access.own.agent || access.own.other !== null || payoff ? "Change your own costs" : "Add your own costs"}
          </button>
          {open ? <OwnCostsDialog access={access} onClose={() => setOpen(false)} payoff={payoff} /> : null}
        </>
      ) : null}
    </div>
  );
}

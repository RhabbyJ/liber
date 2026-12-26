"use client";

import { useState } from "react";
import { Icon } from "../icon";
import { Dialog, DialogBody } from "../ui/dialog";
import styles from "./letter-rail.module.css";
import { MoneyPanel, type OwnCostsAccess } from "./money-panel";
import { signed, type Sums } from "./sums";

/** On phones the sum stands in the bar at the bottom, and how it comes about is one press away. */
export function SumButton({ access, compared, label, sums }: { access: OwnCostsAccess; compared?: string | null; label?: string; sums: Sums & { total: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button aria-haspopup="dialog" className={styles.sum} onClick={() => setOpen(true)} type="button">
        <span>{label ?? sums.label}<Icon name="info" size={16} /></span>
        <strong>{signed(sums.total)}</strong>
      </button>
      {open ? <Dialog onClose={() => setOpen(false)} open title="Your costs"><DialogBody><MoneyPanel access={access} compared={compared} explained sums={sums} /></DialogBody></Dialog> : null}
    </>
  );
}

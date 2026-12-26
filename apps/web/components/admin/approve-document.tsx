"use client";

import type { BUYER_DOCUMENTS } from "@liber/validators";
import { useState } from "react";
import { approveDocument } from "../../server/admin/actions";
import { isCovered, lastDay } from "../../lib/badge-review";
import { date, dayKey, money } from "../../lib/format";
import { Field, Input, NumberInput } from "../ui/form";
import styles from "./approve-document.module.css";
import { Question } from "./question";
import panel from "./question.module.css";

/** Accepts a buyer's paper about money, up to a price and until the day it says itself. The same question changes both later. */
export function ApproveDocument({ className, covers, day, fields, label, longest, name, rule, wants }: {
  className?: string;
  /** What the box begins with: the present price, or the buyer's highest one, which most papers are made for. */
  covers: number | null;
  /** The present last day, once it is approved. */
  day?: string;
  fields: Record<string, string>;
  label: string;
  /** The last day it can count, whatever it says itself. */
  longest: string;
  name: string;
  rule: (typeof BUYER_DOCUMENTS)[number];
  /** The buyer's highest price. */
  wants: number | null;
}) {
  const first = { amount: covers, noDate: false, written: day ?? "" };
  const [draft, setDraft] = useState(first);
  const { amount, noDate, written } = draft;
  const change = (part: Partial<typeof first>) => setDraft({ ...draft, ...part });
  // It was changed: the next time the question begins with what counts now.
  const [known, setKnown] = useState(`${day} ${covers}`);
  if (known !== `${day} ${covers}`) { setKnown(`${day} ${covers}`); setDraft(first); }
  const today = dayKey(new Date());
  const last = lastDay(longest, noDate ? "" : written);
  return (
    <Question
      action={approveDocument}
      className={className}
      confirm={day ? "Change" : "Approve"}
      danger={false}
      fields={fields}
      label={label}
      letter="A"
      looked={!day}
      onDone={() => setDraft(first)}
      title={day ? "Change what the badge covers" : `Approve this ${rule.sentence}`}
    >
      <div className={panel.list}>
        <div className={styles.part}>
          <Field label={`Valid until, as on the ${rule.short}`} name="validUntil">
            <Input disabled={noDate} min={today} onChange={({ currentTarget: { value } }) => change({ written: value })} type="date" value={noDate ? "" : written} />
          </Field>
          <label className="check"><input checked={noDate} name="noDate" onChange={({ currentTarget: { checked } }) => change({ noDate: checked })} type="checkbox" />No date on the {rule.short}</label>
          {(noDate || written) && last >= today ? <p className="meta">The badge counts until {date(`${last}T12:00:00Z`)}{!noDate && written > longest ? `, ${rule.days === 365 ? "a year" : `${rule.days} days`} at most` : ""}.</p> : null}
        </div>
        <div className={styles.part}>
          <Field hint={`The highest price this ${rule.short} is enough for, with the loan or down payment it names.`} label="Covers homes up to" name="covers">
            <NumberInput money onValue={(price) => change({ amount: price })} value={amount} />
          </Field>
          {isCovered(amount, wants) ? null : <p role="status">{name} looks for homes up to {money(wants!)}. Sellers won&apos;t see the badge until that is lower.</p>}
        </div>
      </div>
    </Question>
  );
}

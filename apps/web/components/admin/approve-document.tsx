"use client";

import type { BUYER_DOCUMENTS } from "@liber/validators";
import { useState } from "react";
import { approveDocument } from "../../server/admin/actions";
import { isAboutMoney, isCovered, lastDay } from "../../lib/badge-review";
import { date, dayKey, money } from "../../lib/format";
import { Field, Input, NumberInput } from "../ui/form";
import styles from "./approve-document.module.css";
import { Question } from "./question";
import panel from "./question.module.css";

/** Where the price stands on each kind. */
const ENOUGH = {
  IDENTITY: "",
  PRE_APPROVAL: "The highest price on the letter. If it only names a loan, the loan and its down payment together.",
  VERIFIED_FUNDS: "The highest price the money on it is enough for.",
} as const;

/**
 * Accepts a buyer's paper: until the day it says itself, if it is of a kind that says one, and up to a price, if it is about
 * money. What it is worth is read from the paper, so nothing is filled in. The same question changes both later.
 */
export function ApproveDocument({ badge, className, fields, label, longest, name, rule, wants }: {
  /** What counts now, once it is approved. */
  badge?: { covers: number | null; day: string };
  className?: string;
  fields: Record<string, string>;
  label: string;
  /** The last day it can count, whatever it says itself. */
  longest: string;
  name: string;
  rule: (typeof BUYER_DOCUMENTS)[number];
  /** The buyer's highest price. */
  wants: number | null;
}) {
  const first = { amount: badge?.covers ?? null, noDate: !rule.dated, written: badge?.day ?? "" };
  const [draft, setDraft] = useState(first);
  const { amount, noDate, written } = draft;
  const change = (part: Partial<typeof first>) => setDraft({ ...draft, ...part });
  // It was changed: the next time the question begins with what counts now.
  const present = `${badge?.day} ${badge?.covers}`;
  const [known, setKnown] = useState(present);
  if (known !== present) { setKnown(present); setDraft(first); }
  const today = dayKey(new Date());
  const last = lastDay(longest, noDate ? "" : written);
  const until = (noDate || written) && last >= today
    ? <p className="meta">The badge counts until {date(`${last}T12:00:00Z`)}{!noDate && written > longest ? `, ${rule.days === 365 ? "a year" : `${rule.days} days`} at most` : ""}.</p> : null;
  return (
    <Question
      action={approveDocument}
      className={className}
      confirm={badge ? "Change" : "Approve"}
      danger={false}
      fields={rule.dated ? fields : { ...fields, noDate: "on" }}
      label={label}
      letter="A"
      looked={!badge}
      onDone={() => setDraft(first)}
      title={badge ? "Change what the badge covers" : `Approve this ${rule.sentence}`}
    >
      <div className={panel.list}>
        {rule.dated ? (
          <div className={styles.part}>
            <Field label={`Valid until, as on the ${rule.short}`} name="validUntil">
              <Input disabled={noDate} min={today} onChange={({ currentTarget: { value } }) => change({ written: value })} type="date" value={noDate ? "" : written} />
            </Field>
            <label className="check"><input checked={noDate} name="noDate" onChange={({ currentTarget: { checked } }) => change({ noDate: checked })} type="checkbox" />No date on the {rule.short}</label>
            {until}
          </div>
        ) : null}
        {isAboutMoney(rule) ? (
          <div className={styles.part}>
            <Field hint={ENOUGH[rule.value]} label="Covers homes up to" name="covers">
              <NumberInput money onValue={(price) => change({ amount: price })} value={amount} />
            </Field>
            {wants === null ? null : <p className="meta" role="status">{name} looks for homes up to {money(wants)}.{isCovered(amount, wants) ? "" : " Sellers won't see the badge until that is lower."}</p>}
            {rule.dated ? null : until}
          </div>
        ) : null}
      </div>
    </Question>
  );
}

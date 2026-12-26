"use client";

import { needsWords, REPORT_DETAILS_MAX } from "@liber/validators";
import { useState } from "react";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, Field, LeaveButton, SubmitButton, Textarea } from "../ui/form";
import styles from "./report.module.css";

type Reasons = readonly { label: string; value: string }[];

/** Tells the admins about somebody or something they wrote, and blocks them as well on request. The same form everywhere. Nobody else hears of it. */
export function Report<T>({ action, blocked = false, fields, name, onClose, onDone, open, question, quote, reads, reasons, title }: {
  action: FormAction<T>;
  /** The reader has blocked this person already. */
  blocked?: boolean;
  /** What it is about. */
  fields: Record<string, string>;
  /** The first name of the person it is about. */
  name: string;
  onClose: () => void;
  onDone?: (result: Extract<ActionResult<T>, { ok: true }>) => void;
  open: boolean;
  question: string;
  /** Their words, when it is about some. */
  quote?: string;
  /** What an admin gets to see. */
  reads: string;
  reasons: Reasons;
  title: string;
}) {
  return (
    <Dialog onClose={onClose} open={open} title={title}>
      <ActionForm action={action} fields={fields} onSuccess={(result) => { onClose(); onDone?.(result); }}>
        <DialogBody>
          {quote ? <blockquote className={styles.quote}><p dir="auto">{quote}</p></blockquote> : null}
          <Why question={question} reasons={reasons} />
          {blocked ? null : <label className={`check ${styles.block}`}><input name="block" type="checkbox" value="on" />Block {name} too. This ends everything open between you.</label>}
          <p className="meta">{reads} {name} isn&apos;t told.</p>
        </DialogBody>
        <DialogFoot>
          <LeaveButton onClick={onClose} />
          <SubmitButton className="button danger">Report</SubmitButton>
        </DialogFoot>
      </ActionForm>
    </Dialog>
  );
}

/** A part of its own, so that it begins anew whenever the dialog opens. "Something else" needs words. */
function Why({ question, reasons }: { question: string; reasons: Reasons }) {
  const [reason, setReason] = useState("");
  const isOther = needsWords(reason);
  return (
    <>
      <Field group label={question} name="category">
        <div className={styles.reasons}>
          {reasons.map(({ label, value }, index) => (
            <label className="check" key={value}>
              <input checked={reason === value} data-focus={index ? undefined : ""} name="category" onChange={() => setReason(value)} type="radio" value={value} />{label}
            </label>
          ))}
        </div>
      </Field>
      <Field label={isOther ? "Say what is wrong" : "Anything we should know?"} name="details" optional={!isOther}><Textarea max={REPORT_DETAILS_MAX} rows={3} /></Field>
    </>
  );
}

"use client";

import { labelOf, REPORT_STEPS, SUSPENSIONS, type ReportStep } from "@liber/validators";
import { useState } from "react";
import { actOnReport } from "../../server/admin/actions";
import { Field } from "../ui/form";
import { Reasons, Words, type Draft } from "./decide-button";
import styles from "./decide-button.module.css";
import { Question } from "./question";
import panel from "./question.module.css";
import { reasonsFrom } from "./reasons";

const reasons = reasonsFrom(SUSPENSIONS);
const EMPTY: Draft = { note: "", reason: "" };

/** What can be done about a report: one step or several, with one reason. `steps` are the ones that still make sense. */
export function TakeAction({ className = "button", fields, name, steps }: {
  className?: string;
  fields: Record<string, string>;
  /** The first name of the person it is about. */
  name: string;
  steps: { hint: string; value: ReportStep }[];
}) {
  const [chosen, setChosen] = useState<ReportStep[]>([]);
  const [draft, setDraft] = useState(EMPTY);
  const taken = chosen.filter((step) => steps.some(({ value }) => value === step));
  return (
    <Question
      action={actOnReport}
      className={className}
      confirm={taken.length === 1 ? labelOf(REPORT_STEPS, taken[0]!) : "Take action"}
      fields={fields}
      label="Take action"
      letter="A"
      onDone={() => { setChosen([]); setDraft(EMPTY); }}
      title="Take action"
    >
      <div className={panel.list}>
        <Field group label="What to do" name="steps">
          <div className={styles.choices} data-few="">
            {steps.map(({ hint, value }) => (
              <label key={value}>
                <input
                  checked={taken.includes(value)}
                  name="steps"
                  onChange={({ currentTarget: { checked } }) => setChosen(checked ? [...taken, value] : taken.filter((one) => one !== value))}
                  type="checkbox"
                  value={value}
                />
                <span>{labelOf(REPORT_STEPS, value)}<span className={`meta ${styles.hint}`}>{hint}</span></span>
              </label>
            ))}
          </div>
        </Field>
        <Reasons draft={draft} onDraft={setDraft} reasons={reasons} />
      </div>
      <Words draft={draft} onDraft={setDraft} reader={taken.some((step) => step !== "END") ? `${name} reads this.` : "Only admins read this."} reasons={reasons} />
    </Question>
  );
}

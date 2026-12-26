"use client";

import type { LoiRole, LoiTerms } from "@liber/validators/src/loi-terms";
import type { ReactNode } from "react";
import { Field, Input, Textarea } from "../ui/form";

/** What every editor of a line gets. */
export type EditProps = {
  about: {
    /** In dollars. */
    askingPrice: number | null;
    /** Where the map puts the home. Null when it can't tell. */
    inLosAngeles: boolean | null;
    /** The other person's first name. */
    other: string;
    role: LoiRole;
    /** What this one is held against: "Maya's version", "your version". Empty for a first letter. */
    version: string;
  };
  /** The name of the line stands beside the controls already. */
  bare?: boolean;
  /** The version this one answers, or null for a first letter. */
  base: LoiTerms | null;
  /** What is still wrong with the line, by field: see checkTerms(). */
  errors?: Record<string, string>;
  /** What the line is about, where its name does not say it. */
  hint?: string;
  /** Takes the whole letter, because one line can bring others with it. */
  onTerms: (terms: LoiTerms) => void;
  /** The letter as it was when this line was opened. */
  opened: LoiTerms;
  terms: LoiTerms;
};

/** Usual answers next to a field: one press instead of typing. */
export function Quick<T>({ label, onPick, options, picked }: { label: string; onPick: (value: T) => void; options: { label: string; value: T }[]; picked: (value: T) => boolean }) {
  return (
    <div aria-label={label} className="chips" role="group">
      {options.map((option) => (
        <button aria-pressed={picked(option.value)} className="chip" key={option.label} onClick={() => onPick(option.value)} type="button">{option.label}</button>
      ))}
    </div>
  );
}

/** What is longer than an email address is a text: it is counted, and never cut off while somebody types or pastes. */
const LINE = 254;

/** Short words, or longer ones with `rows`. */
export function TextField({ autoComplete, error, full, hideLabel, hint, inputMode, label, max, name, onText, optional, placeholder, rows = 1, value }: {
  autoComplete?: string;
  error?: string;
  full?: boolean;
  hideLabel?: boolean;
  hint?: ReactNode;
  inputMode?: "email" | "tel" | "text";
  label: string;
  max?: number;
  name: string;
  onText: (text: string) => void;
  optional?: boolean;
  placeholder?: string;
  rows?: number;
  value: string;
}) {
  const control = { autoComplete: autoComplete ?? "off", placeholder, value };
  return (
    <Field error={error} full={full} hideLabel={hideLabel} hint={hint} label={label} name={name} optional={optional}>
      {rows > 1
        ? <Textarea {...control} max={max} onChange={(event) => onText(event.target.value)} rows={rows} />
        : <Input {...control} inputMode={inputMode} maxLength={max && max <= LINE ? max : undefined} onChange={(event) => onText(event.target.value)} type={inputMode === "email" ? "email" : inputMode === "tel" ? "tel" : "text"} />}
    </Field>
  );
}

/** A yes or no beside its words. */
export function Check({ children, checked, onCheck }: { checked: boolean; children: ReactNode; onCheck: (checked: boolean) => void }) {
  return <label className="check"><input checked={checked} onChange={(event) => onCheck(event.target.checked)} type="checkbox" /><span>{children}</span></label>;
}

/** Puts the keyboard on the first thing that is not right: its field, or the first answer of a question. */
export function toFirstError(root: HTMLElement | null) {
  const control = root?.querySelector("[data-field] .field-error")?.closest("[data-field]")?.querySelector<HTMLElement>("input, select, textarea, button");
  control?.blur(); // or whoever is in it already hears nothing
  control?.focus();
}

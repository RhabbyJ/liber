"use client";

import { LOI_LONGEST, LOI_MAX_DAYS, type LoiKey, type LoiPossession } from "@liber/validators/src/loi-terms";
import { useRef, useState } from "react";
import { Field, Segments, Select } from "../ui/form";
import { Check, Quick, TextField, type EditProps } from "./edit-parts";
import styles from "./edit.module.css";
import type { LoiEdit } from "./fields";
import { daysUpTo, MONEY } from "./typed";
import { TypedField } from "./typed-field";

type DaysKey = Extract<LoiKey, `${string}Days`>;
const DAYS = daysUpTo(LOI_MAX_DAYS);

/** Days, with the usual answers one press away. "None" steps back from a contingency or a review: nobody does that by emptying a field. */
export function DaysEditor({ bare, edit, errors, field, hint, label, onTerms, terms }: EditProps & { edit: Extract<LoiEdit, { kind: "days" }>; field: DaysKey; label: string }) {
  const options = [...edit.usual.map((days) => ({ label: String(days), value: days })), ...(edit.none ? [{ label: "None", value: null }] : [])];
  return (
    <TypedField
      error={errors?.value} hideLabel={bare} hint={hint} kind={daysUpTo(edit.max ?? LOI_MAX_DAYS, { none: edit.none, tooMany: edit.tooMany })} label={label} name={field} onValue={(days) => onTerms({ ...terms, [field]: days })}
      placeholder={edit.none ? "None" : undefined} usual={{ label: `Usual days for ${label}`, options }} value={terms[field]}
    />
  );
}

const NEW_POSSESSION: Record<LoiPossession["type"], LoiPossession> = {
  CLOSING: { type: "CLOSING" }, LATER: { days: null, type: "LATER" }, OTHER: { note: "", type: "OTHER" },
  RENT_BACK: { cents: null, days: null, paid: "ESCROW", type: "RENT_BACK" }, TENANT: { estoppel: true, note: "", type: "TENANT" },
};

export function PossessionEditor({ about: { other, role }, errors, onTerms, terms }: EditProps) {
  const { possession } = terms;
  const buying = role === "BUYER";
  const change = (next: LoiPossession) => onTerms({ ...terms, possession: next });
  // Whoever looks at another way and comes back finds what they had typed.
  const tried = useRef<Partial<Record<LoiPossession["type"], LoiPossession>>>({});

  function choose(type: LoiPossession["type"]) {
    tried.current[possession.type] = possession;
    change(tried.current[type] ?? NEW_POSSESSION[type]);
  }

  return (
    <div className={styles.edit}>
      <Field label={buying ? "When do you get the keys?" : `When does ${other} get the keys?`} name="possession">
        <Select onChange={(event) => choose(event.target.value as LoiPossession["type"])} value={possession.type}>
          <option value="CLOSING">At closing</option>
          <option value="LATER">Some days after closing</option>
          <option value="RENT_BACK">{buying ? `${other} stays for a while and pays rent` : "I stay for a while and pay rent"}</option>
          <option value="TENANT">A tenant lives there and stays</option>
          <option value="OTHER">Another way</option>
        </Select>
      </Field>
      {possession.type === "LATER" ? (
        <div className={styles.short}><TypedField error={errors?.days} kind={DAYS} label="Days after closing" name="possession-days" onValue={(days) => change({ ...possession, days })} placeholder="3" value={possession.days} /></div>
      ) : null}
      {possession.type === "RENT_BACK" ? (
        <>
          <div className={styles.pair}>
            <TypedField error={errors?.days} kind={DAYS} label={buying ? `${other} stays` : "You stay"} name="possession-days" onValue={(days) => change({ ...possession, days })} placeholder="14" value={possession.days} />
            <TypedField
              error={errors?.cents} hint="0 for none" kind={MONEY} label={possession.paid === "MONTHLY" ? "Rent for a month" : "Rent for the whole time"} name="possession-rent" onValue={(cents) => change({ ...possession, cents })}
              value={possession.cents}
            />
          </div>
          <Field error={errors?.paid} group hideLabel label="How the rent is paid" name="possession-paid">
            <Segments
              onValue={(paid) => change({ ...possession, paid: paid as "ESCROW" | "MONTHLY" })} options={[{ label: "In one sum at closing", value: "ESCROW" }, { label: "Every month", value: "MONTHLY" }]}
              value={possession.paid}
            />
          </Field>
        </>
      ) : null}
      {possession.type === "TENANT" ? (
        <>
          <TextField error={errors?.note} label="About the lease" max={LOI_LONGEST.possession} name="possession-note" onText={(note) => change({ ...possession, note })} placeholder="Month to month, $3,200" rows={2} value={possession.note} />
          <Check checked={possession.estoppel} onCheck={(estoppel) => change({ ...possession, estoppel })}>The tenant confirms the lease in writing before closing</Check>
        </>
      ) : null}
      {possession.type === "OTHER" ? <TextField error={errors?.note} label="How the home is handed over" max={LOI_LONGEST.possession} name="possession-note" onText={(note) => change({ ...possession, note })} rows={2} value={possession.note} /> : null}
    </div>
  );
}

/** The city has taxes of its own. The map's answer is a proposal in words; nobody's answer is chosen for them. */
export function CityEditor({ about: { inLosAngeles }, bare, errors, onTerms, terms }: EditProps) {
  return (
    <Field
      error={errors?.value} group hideLabel={bare} hint={`${inLosAngeles === null ? "" : `Our map says ${inLosAngeles ? "yes" : "no"}. Is that right? `}The city has a transfer tax of its own, so the costs depend on it.`}
      label="Is the home inside the City of Los Angeles?" name="city"
    >
      <Segments onValue={(city) => onTerms({ ...terms, city: city as "NO" | "UNSURE" | "YES" })} options={[{ label: "Yes", value: "YES" }, { label: "No", value: "NO" }, { label: "Not sure", value: "UNSURE" }]} value={terms.city ?? ""} />
    </Field>
  );
}

/** California asks for deaths of the last three years. Only the seller can answer. */
export function DeathEditor({ onTerms, terms }: EditProps) {
  return (
    <Field group hint="The buyer sees that the answer is yours." label="Has anybody died on the property in the last three years?" name="death">
      <Segments onValue={(answer) => onTerms({ ...terms, death: { answer: answer as "NO" | "YES", fromSeller: true } })} options={[{ label: "No", value: "NO" }, { label: "Yes", value: "YES" }]} value={terms.death?.answer ?? ""} />
    </Field>
  );
}

const USUAL_ITEMS = ["Refrigerator", "Washer", "Dryer", "Stove and oven", "Dishwasher", "Microwave", "Curtains and blinds", "Solar panels", "EV charger"];

/** What stays in the home: the usual things to tick, and anything else in words. */
export function ItemsEditor({ errors, onTerms, terms }: EditProps) {
  const { included } = terms;
  /** The words as they stand while somebody writes, and what was ticked before: "dryer" on the way to "dryer vent" ticks nothing. */
  const [typing, setTyping] = useState<{ ticked: string[]; text: string } | null>(null);
  const [ticked, others] = [included.filter(isUsual), included.filter((item) => !isUsual(item))];
  const set = (items: string[]) => onTerms({ ...terms, included: items.filter((item, index) => items.findIndex((one) => isSame(one, item)) === index) });
  const has = (item: string) => included.some((one) => isSame(one, item));

  function write(text: string) {
    const next = { ticked: typing?.ticked ?? ticked, text };
    setTyping(next);
    set([...next.ticked, ...text.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean)]);
  }

  return (
    <div className={styles.edit} onBlur={() => setTyping(null)}>
      <Quick
        label="What stays in the home" onPick={(item) => set(has(item) ? included.filter((one) => !isSame(one, item)) : [...ticked, item, ...others])}
        options={USUAL_ITEMS.map((item) => ({ label: item, value: item }))} picked={has}
      />
      <TextField error={errors?.value} hint="With commas in between." label="Something else" name="included" onText={write} placeholder="Pool equipment, garden shed" rows={2} value={typing?.text ?? others.join(", ")} />
    </div>
  );
}
const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
const isUsual = (item: string) => USUAL_ITEMS.some((usual) => isSame(usual, item));

type WordsKey = Extract<LoiKey, "buyerName" | "condition" | "costsNote" | "excluded" | "exclusions" | "saleConditions" | "special" | "vesting">;

export function WordsEditor({ bare, edit, errors, field, hint, label, onTerms, terms }: EditProps & { edit: Extract<LoiEdit, { kind: "text" }>; field: WordsKey; label: string }) {
  return (
    <TextField
      autoComplete={field === "buyerName" ? "name" : undefined} error={errors?.value} hideLabel={bare} hint={hint} label={label} max={edit.max} name={field} onText={(text) => onTerms({ ...terms, [field]: text })}
      placeholder={edit.placeholder} rows={edit.rows ?? 3} value={terms[field]}
    />
  );
}

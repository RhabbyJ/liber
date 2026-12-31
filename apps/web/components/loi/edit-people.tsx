"use client";

import { NO_CONTACT, type LoiAgent, type LoiContact } from "@liber/validators/src/loi-terms";
import { useRef } from "react";
import { Field, Segments } from "../ui/form";
import { TextField, type EditProps } from "./edit-parts";
import styles from "./edit.module.css";

type Part = { autoComplete?: string; hint?: string; inputMode?: "email" | "tel"; key: keyof LoiAgent; label: string; max: number; optional?: boolean; placeholder?: string };
const EMAIL: Part = { inputMode: "email", key: "email", label: "Email", max: 254 };
const PHONE: Part = { inputMode: "tel", key: "phone", label: "Phone", max: 40 };
/** How somebody can be reached. */
const REACH: Part[] = [EMAIL, { ...PHONE, hint: "One of the two is enough." }];

function People<T extends LoiContact>({ change, errors, name, parts, who }: Pick<EditProps, "errors"> & { change: (next: T) => void; name: string; parts: Part[]; who: T }) {
  return (
    <div className={styles.pair}>
      {parts.map(({ key, ...field }) => (
        <TextField {...field} error={errors?.[key]} key={key} name={`${name}-${key}`} onText={(text) => change({ ...who, [key]: text })} value={(who as unknown as LoiAgent)[key]} />
      ))}
    </div>
  );
}

/** Whoever lends the money. The seller may ask them whether the letter is real. */
export function LenderEditor({ errors, onTerms, terms }: EditProps) {
  return (
    <People
      change={(lender) => onTerms({ ...terms, lender })} errors={errors} name="lender"
      parts={[{ key: "company", label: "Lender", max: 160, placeholder: "Bank or broker" }, { key: "name", label: "Contact person", max: 160, optional: true }, ...REACH]} who={terms.lender ?? NO_CONTACT}
    />
  );
}

/** An escrow or title company somebody proposes. */
export function CompanyEditor({ errors, field, onTerms, terms }: EditProps & { field: "escrowCompany" | "titleCompany" }) {
  return (
    <People
      change={(who) => onTerms({ ...terms, [field]: who })} errors={errors} name={field}
      parts={[{ key: "company", label: "Company", max: 160 }, { key: "name", label: "Contact person", max: 160, optional: true }, { ...EMAIL, optional: true }, { ...PHONE, optional: true }]}
      who={terms[field] ?? NO_CONTACT}
    />
  );
}

/** Letters from before had these two; new ones do not ask for them. */
const OLDER: Part[] = [{ key: "name", label: "Contact person", max: 160, optional: true }, { key: "company", label: "Company", max: 160, optional: true }];

/** How the other person reaches the buyer. A first letter begins with the account's address, which nobody has seen until it is submitted. */
export function ContactEditor({ errors, onTerms, opened, terms }: EditProps) {
  // As it was when the line was opened: a field that is just being emptied must not go away.
  const before = opened.buyerContact as LoiAgent;
  const older = OLDER.filter(({ key }) => before[key] && before.name !== opened.buyerName);
  return (
    <People
      change={(buyerContact) => onTerms({ ...terms, buyerContact })} errors={errors} name="buyerContact"
      parts={[...older, ...REACH.map((part) => ({ ...part, autoComplete: part.key === "email" ? "email" : "tel" }))]} who={terms.buyerContact}
    />
  );
}

const NO_AGENT: LoiAgent = { ...NO_CONTACT, license: "" };

/** Whether somebody represents the buyer. Their commission is a line of its own. */
export function AgentEditor({ errors, onTerms, terms }: EditProps) {
  const { agent, agentFee } = terms;
  // Whoever says no and thinks better of it finds what they had typed.
  const known = useRef<Pick<typeof terms, "agent" | "agentFee">>({ agent: NO_AGENT, agentFee: { amount: null, payer: null } });

  function choose(answer: string) {
    if (agent) known.current = { agent, agentFee };
    onTerms({ ...terms, ...(answer === "YES" ? known.current : { agent: null, agentFee: null }) });
  }

  return (
    <div className={styles.edit}>
      <Field group label="Do you have an agent?" name="agent">
        <Segments onValue={choose} options={[{ label: "No", value: "NO" }, { label: "Yes", value: "YES" }]} value={agent ? "YES" : "NO"} />
      </Field>
      {agent ? (
        <People
          change={(next) => onTerms({ ...terms, agent: next })} errors={errors} name="agent"
          parts={[{ key: "name", label: "Agent's name", max: 160 }, { key: "company", label: "Brokerage", max: 160, optional: true }, ...REACH, { key: "license", label: "License number", max: 40, optional: true }]} who={agent}
        />
      ) : null}
    </div>
  );
}

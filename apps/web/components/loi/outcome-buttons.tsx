"use client";

import type { LoiOutcomeWord, LoiRole } from "@liber/validators";
import type { ReactNode } from "react";
import { countOf } from "../../lib/format";
import { sayLoiOutcome } from "../../server/loi/actions";
import { ConfirmButton } from "../ui/confirm-button";
import type { LetterState } from "./types";

export type Saying = {
  home: string;
  letterId: string;
  /** The other person's first name. */
  name: string;
  /** How many others a seller still deals with about this home. */
  others: number;
  role: LoiRole;
  state: LetterState;
};

function Say({ children, className, confirm, danger = false, label, of: { letterId, state }, say, title }: {
  children: ReactNode; className: string; confirm: string; danger?: boolean; label: string; of: Saying; say: LoiOutcomeWord; title: string;
}) {
  return <ConfirmButton action={sayLoiOutcome} className={className} confirm={confirm} danger={danger} fields={{ letterId, say, was: state }} label={label} title={title}>{children}</ConfirmButton>;
}

export function ContractButton({ className, of }: { className: string; of: Saying }) {
  return (
    <Say className={className} confirm="We have a contract" label="We have a contract" of={of} say="CONTRACT" title="Is there a contract?">
      <p>Say so once you have both signed the purchase agreement. {of.name} will be told.</p>
    </Say>
  );
}

/** For a seller this also puts the home away: it says what ends with it. */
export function ClosedButton({ className, of }: { className: string; of: Saying }) {
  const { home, name, others, role, state } = of;
  if (role === "BUYER") {
    return (
      <Say className={className} confirm="The sale closed" label="The sale closed" of={of} say="SALE_CLOSED" title="Has the sale closed?">
        <p>Say so once the home is yours. {name} will be told.</p>
      </Say>
    );
  }
  return (
    <Say className={className} confirm="The home is sold" label={state === "sold" ? "Mark the home as sold" : "The sale closed"} of={of} say="SALE_CLOSED" title="Has the sale closed?">
      <p>{home} goes to your archive as sold, and this chat ends. {name} will be told, and keeps the page of the home and this LOI.</p>
      {others ? <p>What is still open with {countOf(others, "other buyer")} ends, too. They read that the home is no longer available.</p> : null}
    </Say>
  );
}

export function FellButton({ className, of }: { className: string; of: Saying }) {
  return (
    <Say className={className} confirm="It fell through" danger label="It fell through" of={of} say="FELL_THROUGH" title="Did the sale fall through?">
      <p>These terms no longer stand then, and {of.name} will be told. You can still write to each other, and {of.role === "BUYER" ? "you" : of.name} can start a new LOI.</p>
    </Say>
  );
}

const BACK: Partial<Record<LetterState, { confirm: string; label: string; text: string; title: string }>> = {
  contract: { confirm: "No contract yet", label: "No contract yet", text: "The page goes back to the terms you agreed on.", title: "Is there no contract yet?" },
  fell: { confirm: "It's still on", label: "It's still on", text: "The terms you agreed on stand again.", title: "Is the sale still on?" },
  sold: { confirm: "It hasn't closed", label: "It hasn't closed", text: "The page goes back to where it was before.", title: "Has the sale not closed yet?" },
};
/** Either of the two takes back what one of them said, but only who said so that it fell through. */
export function BackButton({ className, of }: { className: string; of: Saying }) {
  const words = BACK[of.state];
  return words ? <Say className={className} confirm={words.confirm} label={words.label} of={of} say="TAKE_BACK" title={words.title}><p>{words.text} {of.name} will be told.</p></Say> : null;
}

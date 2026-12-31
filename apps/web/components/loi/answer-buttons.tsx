"use client";

import { useState } from "react";
import { listOf } from "../../lib/format";
import { agreeLoi, declineLoi, sendLoiAgain, withdrawLoi } from "../../server/loi/actions";
import { ConfirmButton } from "../ui/confirm-button";
import { Counts } from "../ui/fact-list";
import { contractText } from "./glance";
import { useToPreApproval } from "./pre-approval";
import { BesideTour, useAnswerBy, type Tour } from "./use-answer-by";

/** The letter as this person has it in front of them, and who hears of the answer. */
export type Answering = {
  /** Other buyers a seller has agreed on terms with for this home, or a buyer's other homes. */
  agreedWith: string[];
  /** Those of them with whom there is a contract. */
  contractWith: string[];
  /** The letter in a few words, see glanceLine(). */
  facts: string[];
  /** The chat is on hold: one can still say no, but nothing new can be sent. */
  held: boolean;
  home: string;
  letterId: string;
  /** It is paid with a loan, and the buyer's pre-approval is missing. */
  needsPaper: boolean;
  other: string;
  price: string;
  selling: boolean;
  sequence: number;
  tour: Tour;
};

/** The same press is the same id, so a repeated request does nothing. Use these with a key that changes with the version. */
function useSeen({ letterId, sequence }: Answering) {
  const [actionId] = useState(() => crypto.randomUUID());
  return { actionId, letterId, sequence };
}

/** To what somebody is about to say yes. */
function Gist({ of }: { of: Answering }) {
  const { agreedWith, facts, home, price, selling } = of;
  const bound = contractText(of);
  return (
    <>
      <div>
        <p><strong>{price}</strong> for {home}</p>
        <Counts className="soft" parts={facts} />
      </div>
      {bound ? <p><strong>{bound}</strong></p> : agreedWith.length ? <p>You already agreed on terms {selling ? `with ${listOf(agreedWith)} for this home` : `for ${listOf(agreedWith)}`}.</p> : null}
    </>
  );
}

export function AgreeButton({ className = "", of }: { className?: string; of: Answering }) {
  const [fields, toPreApproval] = [useSeen(of), useToPreApproval()];
  const look = { className: `button ${of.contractWith.length ? "secondary " : ""}${className}`, label: <span>Agree to terms <small>for contract preparation</small></span> };
  if (of.needsPaper) return <button className={look.className} onClick={toPreApproval} type="button">{look.label}</button>;
  return (
    <ConfirmButton {...look} action={agreeLoi} confirm="Agree to terms" danger={false} fields={fields} title="Agree to terms for contract preparation?">
      <Gist of={of} />
      <p>You and {of.other} then have the same terms on paper, ready for whoever prepares the contract. Both of you can download them.</p>
      <p>This is not a contract. Nothing is bought or sold until there is one, and these terms can&apos;t be changed here anymore.</p>
    </ConfirmButton>
  );
}

/** The time ran out, and the terms are still right: they go out once more without the editor. */
export function AgainButton({ className = "", of }: { className?: string; of: Answering }) {
  const [fields, toPreApproval, until] = [useSeen(of), useToPreApproval(), useAnswerBy()];
  const look = { className: `button ${className}`, label: "Propose the same terms again" };
  if (of.needsPaper) return <button className={look.className} onClick={toPreApproval} type="button">{look.label}</button>;
  return (
    <ConfirmButton {...look} action={sendLoiAgain} confirm={of.selling ? "Submit counter" : "Submit LOI"} danger={false} fields={fields} title="Propose the same terms again?">
      <Gist of={of} />
      <p>{of.other} can reply until {until}.</p>
      <BesideTour tour={of.tour} />
      <p className="fine">This is not an offer, a contract or a signature.</p>
    </ConfirmButton>
  );
}

/** How it goes on after a letter has ended. */
const after = ({ held, other, selling }: Answering) => (held ? "A new one can be sent once the hold is lifted." : `You can still write to each other, and ${selling ? other : "you"} can start a new one.`);

export function DeclineButton({ className, of }: { className?: string; of: Answering }) {
  return (
    <ConfirmButton action={declineLoi} cancel="Keep it" className={className} confirm="Decline" fields={useSeen(of)} label="Decline" title="Decline these terms?">
      <p>This ends the LOI, and {of.other} is told. {after(of)}</p>
    </ConfirmButton>
  );
}

export function WithdrawButton({ className, of }: { className?: string; of: Answering }) {
  return (
    <ConfirmButton action={withdrawLoi} cancel="Keep it" className={className} confirm="Withdraw" fields={useSeen(of)} label="Withdraw" title="Withdraw this version?">
      <p>{of.other} can&apos;t answer it anymore, and is told. {after(of)}</p>
    </ConfirmButton>
  );
}

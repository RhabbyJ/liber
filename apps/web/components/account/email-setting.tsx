"use client";

import { useState } from "react";
import { confirmEmailChange, resendEmailCodes, startEmailChange } from "../../server/account/settings";
import { CodeField, SendAgain } from "../auth/code-form";
import { EmailField } from "../auth/email-field";
import { onEnter } from "../auth/enter";
import fields from "../auth/fields.module.css";
import { PasswordField } from "../auth/password-field";
import { refused } from "../auth/refusal";
import { DialogBody } from "../ui/dialog";
import { ActionForm, SubmitButton } from "../ui/form";
import { Change, ChangeFoot } from "./change";

/** A new address that waits for the codes `sent` last. `open` are the mailboxes that still have to confirm. */
type WaitingChange = { email: string; open: ("new" | "old")[]; secondsLeft: number; sent: number };

type Props = { change: WaitingChange | null; email: string; support: string | null };

export function ChangeEmail({ change, email, support }: Props) {
  // Another address after all, after a typo for example.
  const [again, setAgain] = useState(false);
  return (
    <Change
      onClose={() => setAgain(false)}
      title={!change || again ? "Change your email" : change.open.length > 1 ? "Enter the codes" : "Enter the code"}
      what="email"
      words={change ? "Enter codes" : undefined}
    >
      {(close) => (change && !again
        ? <Codes key={change.sent} change={change} email={email} onAgain={() => setAgain(true)} onDone={close} support={support} />
        : (
          <ActionForm action={startEmailChange} className={fields.steady} noValidate onKeyDown={onEnter} onSuccess={() => setAgain(false)} refused={refused}>
            <DialogBody>
              <p>Both addresses get a code, so nobody else can move your account.</p>
              <EmailField enterKeyHint="next" fresh label="New email" starts />
              <PasswordField label="Your password" name="current" />
            </DialogBody>
            <ChangeFoot onCancel={close}>Send codes</ChangeFoot>
          </ActionForm>
        ))}
    </Change>
  );
}

function Codes({ change, email, onAgain, onDone, support }: Omit<Props, "change"> & { change: WaitingChange; onAgain: () => void; onDone: () => void }) {
  const isLast = change.open.length === 1;
  return (
    <DialogBody>
      <ActionForm action={confirmEmailChange} className={fields.form} fields={{ to: change.email }} noValidate onSuccess={({ message }) => { if (message) onDone(); }} refused={refused}>
        {change.open.map((which, index) => (
          <CodeField
            key={which}
            label={<>Code sent to {which === "new" ? change.email : email}</>}
            name={which}
            sendsItself={isLast}
            starts={index === 0}
          />
        ))}
        <SubmitButton className="button lg block">Confirm</SubmitButton>
      </ActionForm>
      <div className={fields.foot}>
        <SendAgain action={resendEmailCodes} label="Send them again" secondsLeft={change.secondsLeft} />
        <button className="link" onClick={onAgain} type="button">Use another address</button>
      </div>
      {support && change.open.includes("old") ? (
        <p className="meta">Can&apos;t open {email} anymore? <a className="link" href={`mailto:${support}`}>Write to us</a></p>
      ) : null}
    </DialogBody>
  );
}

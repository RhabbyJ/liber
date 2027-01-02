"use client";

import { CODE_LENGTH, codeFrom } from "@liber/validators/src/account";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FormAction } from "../../lib/action-result";
import { withNext } from "../../lib/login-link";
import { correctEmail, resendCode, submitCode } from "../../server/account/actions";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, Field, Input, LeaveButton, SubmitButton, useFormPending } from "../ui/form";
import { EmailField } from "./email-field";
import styles from "./fields.module.css";
import { refused } from "./refusal";
import { useStart } from "./use-start";

type Props = {
  email: string;
  /** The last code is too old to work. */
  expired: boolean;
  kind: "recovery" | "signup";
  /** Where they were going. */
  next?: string;
  /** Until another mail can be asked for. */
  secondsLeft: number;
  support: string | null;
};

/** The code from the mail, and what to do when it does not come. */
export function CodeForm({ email, expired, kind, next = "", secondsLeft, support }: Props) {
  return (
    <>
      {expired ? (
        <ActionForm action={resendCode} attempt className={styles.form} refused={refused}><SubmitButton className="button lg block">Send a new code</SubmitButton></ActionForm>
      ) : (
        <ActionForm action={submitCode} attempt className={styles.form} noValidate refused={refused}>
          <CodeField label={`${CODE_LENGTH}-digit code`} name="code" sendsItself starts />
          <SubmitButton className="button lg block">Continue</SubmitButton>
        </ActionForm>
      )}
      <div className={styles.foot}>
        {expired ? null : <SendAgain action={resendCode} secondsLeft={secondsLeft} />}
        {kind === "signup" ? <WrongAddress email={email} /> : <Link className="link" href={withNext("/forgot-password", next)}>Use another address</Link>}
        <details className={styles.help}>
          <summary>Nothing arrived?</summary>
          <div>
            <p>It can take a few minutes. Check your spam folder, too.</p>
            <p>{kind === "signup"
              ? "If this address has a LiberDoor account already, the email says how to log in instead."
              : "Only addresses with a LiberDoor account get a code. Maybe you signed up with another one."}</p>
            {support ? <p>Still nothing? <a className="link" href={`mailto:${support}`}>Write to us</a></p> : null}
          </div>
        </details>
      </div>
    </>
  );
}

/** Takes a typed or pasted code, also out of a whole line of the mail. */
export function CodeField({ label, length = CODE_LENGTH, name, sendsItself = false, starts = false }: {
  label: ReactNode;
  length?: number;
  name: string;
  /** Sends the form with the last digit. */
  sendsItself?: boolean;
  starts?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const last = useRef("");
  /** A whole code, corrected while the wrong one was on its way. */
  const waits = useRef(false);
  const pending = useFormPending();
  useEffect(() => {
    const { current } = input;
    if (pending || !current) return;
    if (waits.current && current.value.length === length) current.form?.requestSubmit();
    // A wrong code stays to be compared with the one in the email. The next digit typed takes its place.
    else if (current.matches("[aria-invalid]:focus")) current.select();
    waits.current = false;
  }, [length, pending]);

  return (
    <Field label={label} name={name}>
      <Input
        autoComplete="one-time-code"
        className={`input ${styles.code}`}
        data-focus={useStart(input, starts)}
        inputMode="numeric"
        onChange={({ currentTarget }) => {
          const digits = codeFrom(currentTarget.value, length);
          if (currentTarget.value !== digits) currentTarget.value = digits;
          const isNew = digits !== last.current; // one digit too many changes nothing
          last.current = digits;
          if (!sendsItself || !isNew || digits.length !== length) return;
          if (pending) waits.current = true;
          else currentTarget.form?.requestSubmit();
        }}
        ref={input}
      />
    </Field>
  );
}

/** "Send it again", once the pause between two mails is over. */
export function SendAgain<T>({ action, label = "Send it again", secondsLeft }: { action: FormAction<T>; label?: string; secondsLeft: number }) {
  return (
    // It has no field beside which anything could be said.
    <ActionForm action={action} refused={(refusal) => refused({ ...refusal, errors: undefined })}>
      <AgainButton key={secondsLeft} label={label} secondsLeft={secondsLeft} />
    </ActionForm>
  );
}

function AgainButton({ label, secondsLeft }: { label: string; secondsLeft: number }) {
  const pending = useFormPending();
  const [left, setLeft] = useState(secondsLeft);

  useEffect(() => {
    const end = performance.now() + secondsLeft * 1_000;
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((end - performance.now()) / 1_000));
      setLeft(now);
      if (!now) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  return (
    <button
      aria-disabled={left > 0 || pending || undefined}
      className={styles.again}
      onClick={(event) => { if (left > 0 || pending) event.preventDefault(); }}
      type="submit"
    >
      {pending ? "Sending…" : left > 0 ? `${label} in ${left} s` : label}
    </button>
  );
}

function WrongAddress({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button aria-haspopup="dialog" className="link" onClick={() => setOpen(true)} type="button">Wrong address?</button>
      <Dialog onClose={() => setOpen(false)} open={open} title="Which address is right?">
        <ActionForm action={correctEmail} attempt className={styles.steady} fields={{ from: email }} noValidate onSuccess={() => setOpen(false)} refused={refused}>
          <DialogBody><EmailField defaultValue={email} starts /></DialogBody>
          <DialogFoot>
            <LeaveButton onClick={() => setOpen(false)} />
            <SubmitButton>Send code</SubmitButton>
          </DialogFoot>
        </ActionForm>
      </Dialog>
    </>
  );
}

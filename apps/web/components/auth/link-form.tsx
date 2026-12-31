"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { submitAddressLink, submitLink } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import styles from "./fields.module.css";
import { SavedAs } from "./new-password-form";
import { PasswordField } from "./password-field";
import { refused } from "./refusal";
import { useMouse } from "./use-start";

/** The link of a sign-up. In the browser of the sign-up it goes on by itself, anywhere else it asks for the password, too. */
export function SignupLinkForm({ email, here, link }: { email: string; here: boolean; link: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const sent = useRef(false);
  const starts = useMouse();
  useEffect(() => {
    if (!here || sent.current) return;
    sent.current = true;
    button.current?.click();
  }, [here]);

  return (
    <>
      <ActionForm action={submitLink} attempt className={styles.form} fields={{ link }} noValidate refused={refused}>
        {here ? null : <><SavedAs email={email} /><PasswordField starts={starts} /></>}
        <SubmitButton className="button lg block" ref={button}>Confirm and continue</SubmitButton>
      </ActionForm>
      {here ? null : <div className={styles.foot}><Link className="link" href="/forgot-password">Forgot password?</Link></div>}
    </>
  );
}

const ACCOUNT = { OLD_LINK: { href: "/account", label: "Open your account" } };

export function AddressLinkForm({ link }: { link: string }) {
  return (
    <ActionForm action={submitAddressLink} className={styles.form} fields={{ link }} refused={(refusal) => refused(refusal, ACCOUNT)}>
      <SubmitButton className="button lg block">Confirm</SubmitButton>
    </ActionForm>
  );
}

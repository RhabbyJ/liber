"use client";

import { withNext } from "../../lib/login-link";
import { submitForgot } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import { AuthLink } from "./auth-link";
import { EmailField } from "./email-field";
import styles from "./fields.module.css";
import { refused } from "./refusal";
import { useMouse } from "./use-start";

/** `email`: whoever is logged in already. */
export function ForgotForm({ email, next }: { email?: string; next: string }) {
  return (
    <>
      <ActionForm action={submitForgot} attempt className={styles.form} fields={{ next }} noValidate refused={refused}>
        <EmailField defaultValue={email} starts={useMouse()} />
        <SubmitButton className="button lg block">Send code</SubmitButton>
      </ActionForm>
      <div className={styles.foot}>
        {email ? <AuthLink href="/account">Back to your account</AuthLink> : <AuthLink href={withNext("/login", next)}>Back to log in</AuthLink>}
      </div>
    </>
  );
}

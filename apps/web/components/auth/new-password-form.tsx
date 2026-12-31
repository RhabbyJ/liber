"use client";

import { submitNewPassword } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import styles from "./fields.module.css";
import { PasswordField } from "./password-field";
import { refused } from "./refusal";
import { useMouse } from "./use-start";

/** After a code, or on the page of the link from the mail (`link`, see sealLink). */
export function NewPasswordForm({ email, link }: { email: string; link?: string }) {
  return (
    <ActionForm action={submitNewPassword} attempt className={styles.form} fields={link ? { link } : undefined} noValidate refused={refused}>
      <SavedAs email={email} />
      <PasswordField fresh label="New password" starts={useMouse()} />
      <SubmitButton className="button lg block">Save and continue</SubmitButton>
    </ActionForm>
  );
}

/** Tells a password manager whose password this is. Nobody else sees or sends it. */
export function SavedAs({ email }: { email: string }) {
  return <input aria-hidden="true" autoComplete="username" hidden readOnly tabIndex={-1} type="email" value={email} />;
}

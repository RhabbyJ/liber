"use client";

import type { SignupRole } from "@liber/validators/src/account";
import { withNext } from "../../lib/login-link";
import { submitSignUp } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import { AuthLink } from "./auth-link";
import { EmailField } from "./email-field";
import styles from "./fields.module.css";
import { NameField } from "./name-field";
import { PasswordField } from "./password-field";
import { refused } from "./refusal";
import { RoleField } from "./role-field";
import { useMouse } from "./use-start";

export function SignupForm({ next, role }: { next: string; role?: SignupRole }) {
  const hasMouse = useMouse();
  return (
    <>
      <ActionForm action={submitSignUp} className={styles.form} fields={{ next }} noValidate refused={refused}>
        <RoleField defaultValue={role} />
        {/* Without a role the first question is the one above, for which nobody needs a cursor. */}
        <NameField starts={hasMouse && role !== undefined} />
        <EmailField />
        <PasswordField fresh />
        <SubmitButton className="button lg block">Create account</SubmitButton>
        <p className="fine">By creating an account you agree to our <a className="link" href="/terms" target="_blank">terms</a> and <a className="link" href="/privacy" target="_blank">privacy policy</a>.</p>
      </ActionForm>
      <div className={styles.foot}><p>Have an account? <AuthLink href={withNext("/login", next)}>Log in</AuthLink></p></div>
    </>
  );
}

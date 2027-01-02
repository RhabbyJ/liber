"use client";

import type { SignupRole } from "@liber/validators/src/account";
import { useState } from "react";
import { withNext } from "../../lib/login-link";
import { ASK_LAST_NAME } from "../../lib/public-identity";
import { submitSignUp } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import { AuthLink } from "./auth-link";
import { EmailField } from "./email-field";
import { onEnter } from "./enter";
import styles from "./fields.module.css";
import { NameField } from "./name-field";
import { PasswordField } from "./password-field";
import { refused } from "./refusal";
import { RoleField } from "./role-field";
import { useMouse } from "./use-start";

export function SignupForm({ next, role }: { next: string; role?: SignupRole }) {
  const hasMouse = useMouse();
  const [askedName, setAskedName] = useState(false);
  return (
    <>
      <ActionForm
        action={submitSignUp}
        attempt
        className={styles.form}
        fields={{ askedName: askedName ? "yes" : "", next }}
        noValidate
        onKeyDown={onEnter}
        onRefused={({ errors }) => { if (errors?.name === ASK_LAST_NAME) setAskedName(true); }}
        refused={refused}
      >
        <RoleField defaultValue={role} forBuyers={next.startsWith("/buyers/")} />
        {/* Without a role the first question is the one above, for which nobody needs a cursor. */}
        <NameField enterKeyHint="next" starts={hasMouse && role !== undefined} />
        <EmailField enterKeyHint="next" />
        <PasswordField fresh />
        <SubmitButton className="button lg block">Create account</SubmitButton>
        <p className="fine">By creating an account you say that you are 18 or older, and agree to our <a className="link" href="/terms" target="_blank">terms</a> and <a className="link" href="/privacy" target="_blank">privacy policy</a>.</p>
      </ActionForm>
      <div className={styles.foot}><p>Have an account? <AuthLink href={withNext("/login", next)}>Log in</AuthLink></p></div>
    </>
  );
}

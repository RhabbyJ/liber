"use client";

import { useState, useSyncExternalStore } from "react";
import { withNext } from "../../lib/login-link";
import { submitLogIn } from "../../server/account/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import { AuthLink } from "./auth-link";
import { EmailField } from "./email-field";
import { onEnter } from "./enter";
import styles from "./fields.module.css";
import { PasswordField } from "./password-field";
import { refused } from "./refusal";
import { typed } from "./typed";
import { useMouse } from "./use-start";

/** The end of an address, "#notifications" for example. The browser never tells the server, and keeps it here on the way to log in. */
const useHash = () => useSyncExternalStore(onHash, () => location.hash, () => "");
function onHash(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

export function LoginForm({ next: page }: { next: string }) {
  const hash = useHash();
  const next = page && page + hash;
  const starts = useMouse();
  // From the page before.
  const [hasEmail] = useState(() => Boolean(typed().email));
  return (
    <>
      <ActionForm action={submitLogIn} attempt className={styles.form} fields={{ next }} noValidate onKeyDown={onEnter} refused={refused}>
        <EmailField enterKeyHint="next" starts={starts && !hasEmail} />
        <PasswordField starts={starts && hasEmail} />
        <SubmitButton className="button lg block">Log in</SubmitButton>
      </ActionForm>
      <div className={styles.foot}>
        <AuthLink href={withNext("/forgot-password", next)}>Forgot password?</AuthLink>
        <p>New to LiberDoor? <AuthLink href={withNext("/signup", next)}>Create an account</AuthLink></p>
      </div>
    </>
  );
}

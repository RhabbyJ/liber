"use client";

import { chooseRole } from "../../server/account/settings";
import styles from "../auth/fields.module.css";
import { NameField } from "../auth/name-field";
import { refused } from "../auth/refusal";
import { RoleField } from "../auth/role-field";
import { ActionForm, SubmitButton } from "../ui/form";

/** For an account whose sign-up broke off before this was answered. */
export function RoleForm({ name }: { name: string }) {
  return (
    <ActionForm action={chooseRole} className={styles.form} noValidate refused={refused}>
      <RoleField />
      <NameField defaultValue={name} />
      <SubmitButton className="button lg block">Continue</SubmitButton>
      <p className="fine">By going on you say that you are 18 or older, and agree to our <a className="link" href="/terms" target="_blank">terms</a> and <a className="link" href="/privacy" target="_blank">privacy policy</a>.</p>
    </ActionForm>
  );
}

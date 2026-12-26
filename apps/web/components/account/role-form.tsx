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
    </ActionForm>
  );
}

"use client";

import Link from "next/link";
import { savePassword } from "../../server/account/settings";
import { onEnter } from "../auth/enter";
import fields from "../auth/fields.module.css";
import { SavedAs } from "../auth/new-password-form";
import { PasswordField } from "../auth/password-field";
import { refused } from "../auth/refusal";
import { DialogBody } from "../ui/dialog";
import { ActionForm } from "../ui/form";
import { Change, ChangeFoot } from "./change";

export function ChangePassword({ email }: { email: string }) {
  return (
    <Change title="Change your password" what="password">
      {(close) => (
        <ActionForm action={savePassword} className={fields.steady} noValidate onKeyDown={onEnter} onSuccess={close} refused={refused}>
          <DialogBody>
            <SavedAs email={email} />
            <PasswordField enterKeyHint="next" label="Current password" name="current" starts />
            <PasswordField fresh label="New password" />
            <div className={fields.foot}><Link className="link" href="/forgot-password?next=%2Faccount">Forgot password?</Link></div>
          </DialogBody>
          <ChangeFoot onCancel={close}>Save</ChangeFoot>
        </ActionForm>
      )}
    </Change>
  );
}

"use client";

import { saveName } from "../../server/account/settings";
import fields from "../auth/fields.module.css";
import { NameField } from "../auth/name-field";
import { refused } from "../auth/refusal";
import { DialogBody } from "../ui/dialog";
import { ActionForm } from "../ui/form";
import { Change, ChangeFoot } from "./change";

export function ChangeName({ name }: { name: string }) {
  return (
    <Change title="Your name" what="name">
      {(close) => (
        <ActionForm action={saveName} className={fields.steady} noValidate onSuccess={close} refused={refused}>
          <DialogBody><NameField defaultValue={name} starts /></DialogBody>
          <ChangeFoot onCancel={close}>Save</ChangeFoot>
        </ActionForm>
      )}
    </Change>
  );
}

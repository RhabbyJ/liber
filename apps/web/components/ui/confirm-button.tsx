"use client";

import { useState, type ReactNode } from "react";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { Dialog, DialogBody, DialogFoot } from "./dialog";
import { ActionForm, LeaveButton, SubmitButton } from "./form";
import { usePanel } from "./popover";

/**
 * A button for something that cannot simply be undone: it says what will happen and to whom, then does it.
 * `children` is that sentence, plus any fields the action needs (a reason, for example). The keyboard starts on "Cancel",
 * so one Enter too many ends nothing, or where `children` has `data-focus=""`.
 */
export function ConfirmButton<T>({ action, cancel = "Cancel", children, className = "button secondary", confirm, danger = true, fields, label, onSuccess, title }: {
  action: FormAction<T>;
  cancel?: string;
  children: ReactNode;
  className?: string;
  /** The verb on the confirming button: "Block", "Withdraw invite". */
  confirm: string;
  danger?: boolean;
  fields?: Record<string, number | string>;
  label: ReactNode;
  onSuccess?: (result: Extract<ActionResult<T>, { ok: true }>) => void;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const panel = usePanel();
  const ask = () => { panel?.away(); setOpen(true); };
  const leave = () => { setOpen(false); panel?.done(); };
  return (
    <>
      <button aria-haspopup="dialog" className={className} onClick={ask} role={className.includes("menu-item") ? "menuitem" : undefined} type="button">{label}</button>
      <Dialog onClose={leave} open={open} title={title}>
        <ActionForm action={action} fields={fields} onSuccess={(result) => { leave(); onSuccess?.(result); }}>
          <DialogBody>{children}</DialogBody>
          <DialogFoot>
            <LeaveButton data-focus="" onClick={leave}>{cancel}</LeaveButton>
            <SubmitButton className={`button${danger ? " danger" : ""}`}>{confirm}</SubmitButton>
          </DialogFoot>
        </ActionForm>
      </Dialog>
    </>
  );
}

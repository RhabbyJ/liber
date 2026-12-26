"use client";

import { useState, type ReactNode } from "react";
import { Dialog, DialogFoot } from "../ui/dialog";
import { LeaveButton, SubmitButton } from "../ui/form";
import styles from "./account.module.css";

/** "Change" at the end of a row, and the dialog behind it. */
export function Change({ children, onClose, title, what, words = "Change" }: {
  children: (close: () => void) => ReactNode;
  onClose?: () => void;
  title: string;
  /** What is changed, for people who hear the button without its row: "name". */
  what: string;
  words?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => { setOpen(false); onClose?.(); };
  return (
    <>
      <button aria-haspopup="dialog" className={`link ${styles.change}`} onClick={() => setOpen(true)} type="button">
        {words}<span className="visually-hidden"> {what}</span>
      </button>
      <Dialog onClose={close} open={open} title={title}>{children(close)}</Dialog>
    </>
  );
}

export function ChangeFoot({ children, onCancel }: { children: ReactNode; onCancel: () => void }) {
  return (
    <DialogFoot>
      <LeaveButton onClick={onCancel} />
      <SubmitButton>{children}</SubmitButton>
    </DialogFoot>
  );
}

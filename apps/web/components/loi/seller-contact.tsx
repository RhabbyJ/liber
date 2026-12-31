"use client";

import type { LoiSeller } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { nameSeller } from "../../server/loi/actions";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, Field, Input, LeaveButton, SubmitButton } from "../ui/form";

/** Where the seller says who they are, for the agreement. `other` is the buyer's first name. */
export function SellerContact({ className = "button secondary", letterId, other, seller, suggested }: { className?: string; letterId: string; other: string; seller: LoiSeller | null; suggested: LoiSeller | null }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const known = seller ?? suggested;
  return (
    <>
      <button aria-haspopup="dialog" className={className} onClick={() => setOpen(true)} type="button">{seller ? "Change your contact" : "Add your contact"}</button>
      <Dialog onClose={close} open={open} title="Who is selling?">
        <ActionForm action={nameSeller} fields={{ letterId }} noValidate onSuccess={close}>
          <DialogBody>
            <p>Whoever prepares the agreement needs your legal name and a way to reach you. {other} sees it, and it stands in the PDF.{seller ? " Empty all three to take it back." : ""}</p>
            <Field hint="The person or the company that owns the home." label="Legal name" name="name"><Input autoComplete="name" data-focus="" defaultValue={known?.name} /></Field>
            <Field label="Email" name="email"><Input autoComplete="email" defaultValue={known?.email} inputMode="email" /></Field>
            <Field hint="One of the two is enough." label="Phone" name="phone"><Input autoComplete="tel" defaultValue={known?.phone} inputMode="tel" /></Field>
          </DialogBody>
          <DialogFoot>
            <LeaveButton onClick={close} />
            <SubmitButton>Save</SubmitButton>
          </DialogFoot>
        </ActionForm>
      </Dialog>
    </>
  );
}

"use client";

import type { LoiSeller } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { nameSeller } from "../../server/loi/actions";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, Field, Input, LeaveButton, SubmitButton } from "../ui/form";

/** Where the seller says who they are, for the agreement. `other` is the buyer's first name. */
export function SellerContact({ letterId, other, seller }: { letterId: string; other: string; seller: LoiSeller | null }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button aria-haspopup="dialog" className="button secondary" onClick={() => setOpen(true)} type="button">{seller ? "Change your contact" : "Add your contact"}</button>
      <Dialog onClose={close} open={open} title="Who is selling?">
        <ActionForm action={nameSeller} fields={{ letterId }} noValidate onSuccess={close}>
          <DialogBody>
            <p>This is for whoever prepares the agreement. {other} sees it, and it stands in the PDF.{seller ? " Empty all three to take it back." : ""}</p>
            <Field hint="The person or the company that owns the home." label="Legal name" name="name"><Input autoComplete="name" data-focus="" defaultValue={seller?.name} /></Field>
            <Field label="Email" name="email"><Input autoComplete="email" defaultValue={seller?.email} inputMode="email" /></Field>
            <Field hint="One of the two is enough." label="Phone" name="phone"><Input autoComplete="tel" defaultValue={seller?.phone} inputMode="tel" /></Field>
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

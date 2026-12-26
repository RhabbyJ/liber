"use client";

import { useEffect, useRef, useState } from "react";
import { spreadAddress, type TypedAddress } from "../../lib/property-address-text";
import { agreedTo, endingLines, type Ending } from "../../lib/property-ending";
import { changeAddress } from "../../server/homes/actions";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { Alert } from "../ui/feedback";
import { ActionForm, Field, LeaveButton, SubmitButton } from "../ui/form";
import { AddressFields } from "./address-fields";
import type { HomeTarget } from "./part";

/** Changes the address, or first says what ends with the old one. */
export function ChangeAddress({ address, className = "button secondary", target }: { address: TypedAddress; className?: string; target: HomeTarget }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button aria-haspopup="dialog" className={className} onClick={() => setOpen(true)} type="button">{address.street ? "Change address" : "Add the address"}</button>
      {open ? <AddressDialog address={address} onClose={() => setOpen(false)} target={target} /> : null}
    </>
  );
}

function AddressDialog({ address: saved, onClose, target }: { address: TypedAddress; onClose: () => void; target: HomeTarget }) {
  const [address, setAddress] = useState(saved);
  const [ending, setEnding] = useState<Ending | null>(null);
  const [other, setOther] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  // The keyboard stood on "Save", where the red button is now.
  useEffect(() => { if (ending) back.current?.focus(); }, [ending]);

  const action: typeof changeAddress = async (previous, form) => {
    if (!ending) {
      const typed = spreadAddress(address);
      setAddress(typed);
      for (const [name, value] of Object.entries(typed)) form.set(name, value);
    }
    const result = await changeAddress(previous, form);
    // Something in the boxes is wrong, so they have to be there.
    if (!result.ok && result.errors) setEnding(null);
    return result;
  };
  const lines = ending ? endingLines(ending, other) : [];
  return (
    <Dialog onClose={onClose} open title={ending ? "Change the address?" : saved.street ? "Change the address" : "Add the address"}>
      <ActionForm
        action={action}
        fields={ending ? { ...target, ...address, agreed: agreedTo(ending) } : target}
        noValidate
        onSuccess={({ data }) => (data?.ask ? setEnding(data.ask) : onClose())}
      >
        <DialogBody>
          {!ending ? <AddressFields autoFocus onAddress={setAddress} value={address} /> : ending.which ? (
            <Field group hideLabel label="Why it changes" name="other">
              {[{ label: "I mistyped the address", value: "no" }, { label: "It's another home", value: "yes" }].map(({ label, value }) => (
                <label className="check" key={value}>
                  <input checked={other === (value === "yes")} name="other" onChange={() => setOther(value === "yes")} type="radio" value={value} />{label}
                </label>
              ))}
            </Field>
          ) : null}
          <Ends lines={lines} />
        </DialogBody>
        <DialogFoot>
          <LeaveButton onClick={ending ? () => setEnding(null) : onClose} ref={back}>{ending ? "Back" : "Cancel"}</LeaveButton>
          <SubmitButton className={lines.length ? "button danger" : "button"} key={ending ? agreedTo(ending) : ""}>{ending ? "Change the address" : "Save"}</SubmitButton>
        </DialogFoot>
      </ActionForm>
    </Dialog>
  );
}

/** What stops, before it does. */
export function Ends({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <Alert live tone="wait">
      {lines.length === 1 ? lines[0] : <ul className="stack tight">{lines.map((line) => <li key={line}>{line}</li>)}</ul>}
    </Alert>
  );
}

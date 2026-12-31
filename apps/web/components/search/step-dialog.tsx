"use client";

import Link from "next/link";
import type { SellerStep } from "../../server/buyers/seller-step";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { useCloseOnBack } from "./filter-menu";

/** What a seller reads who presses a buyer they may not open yet, and the way there when it is theirs to go. */
export function StepDialog({ name, onClose, step }: { name: string; onClose: () => void; step: SellerStep }) {
  useCloseOnBack(onClose);
  const [title, text] = wordsOf(step, name);
  return (
    <Dialog onClose={onClose} open title={title}>
      <DialogBody><p>{text}</p></DialogBody>
      <DialogFoot>
        <button className="button secondary" onClick={onClose} type="button">Close</button>
        {step.kind === "verify" ? <Link className="button" data-focus="" href={step.href}>{step.hasHome ? "Verify my home" : "Add my home"}</Link> : null}
      </DialogFoot>
    </Dialog>
  );
}

function wordsOf(step: SellerStep, name: string): [title: string, text: string] {
  const then = `After that you see ${name}'s whole profile and can invite them.`;
  switch (step.kind) {
    case "verify": return [`Verify your home to see ${name}'s whole profile`, `Then you can invite them, too.${step.price ? ` The ID check costs ${step.price}, once for all your homes.` : ""}`];
    case "home": return ["We're checking your home", then];
    case "account": return ["We're checking your seller account", then];
    case "hold": return ["Your seller account is on hold", `Until that changes you can't open ${name}'s profile.`];
    case "rejected": return ["Your seller account wasn't approved", `So you can't open ${name}'s profile.`];
  }
}

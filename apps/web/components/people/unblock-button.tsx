"use client";

import { useRef } from "react";
import { unblock } from "../../server/blocks/actions";
import { blockedBuyer } from "../buyer/marks";
import { ActionForm, SubmitButton } from "../ui/form";

/** Takes a block back. Open lists have left the person out since then, and may show them again. */
export function UnblockButton({ code, name }: { code: string; name: string }) {
  const button = useRef<HTMLButtonElement>(null);

  /** The row leaves now. A keyboard would start at the top of the page again: it goes to the next row, or to what comes after the last. */
  function goOn() {
    if (!button.current?.matches(":focus-visible")) return;
    const row = button.current.closest("li")!;
    const next = row.nextElementSibling ?? row.previousElementSibling ?? row.closest("section")!.nextElementSibling;
    next?.querySelector<HTMLElement>("a, button")?.focus();
  }

  return (
    <ActionForm action={unblock} fields={{ code }} onSuccess={() => { blockedBuyer(null); goOn(); }}>
      <SubmitButton aria-label={`Unblock ${name}`} className="button secondary sm" ref={button}>Unblock</SubmitButton>
    </ActionForm>
  );
}

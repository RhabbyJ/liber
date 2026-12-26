"use client";

import type { FormAction } from "../../lib/action-result";
import { ActionForm, SubmitButton } from "../ui/form";
import { toastRefusal } from "../ui/toast";
import { useDeciding } from "./deciding";

/**
 * A decision in one press. A refusal comes as a toast: by then the page behind it shows what somebody else decided, and
 * this button may be gone.
 */
export function PressButton<T>({ action, children, className, fields, letter, looked = false }: {
  action: FormAction<T>;
  children: string;
  className?: string;
  fields?: Record<string, number | string>;
  /** The key that presses it, see keys.tsx. */
  letter?: string;
  /** Only once the documents have been on the screen. */
  looked?: boolean;
}) {
  const deciding = useDeciding();
  if (looked && deciding?.isBlind) return null;
  return (
    <ActionForm<T> action={action} fields={fields} hideMessage onRefused={toastRefusal}>
      <SubmitButton aria-keyshortcuts={letter} className={className} onClick={(event) => { if (deciding && !deciding.may(looked)) event.preventDefault(); }}>{children}</SubmitButton>
    </ActionForm>
  );
}

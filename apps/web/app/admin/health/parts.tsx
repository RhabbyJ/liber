"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ActionForm, SubmitButton } from "../../../components/ui/form";
import { retryEmails } from "../../../server/notify/actions";

const EVERY_MS = 30_000;

/** Reads the page again twice a minute while somebody looks at it, and at once when they come back to it. */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    const timer = setInterval(refresh, EVERY_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}

/** One email, or all of them without an `id`. Its row goes away, so whoever came by keyboard goes on at the heading `backTo`. */
export function TryAgain({ backTo, id, subject }: { backTo: string; id?: string; subject?: string }) {
  return (
    <ActionForm action={retryEmails} fields={id ? { id } : undefined} onSuccess={() => document.getElementById(backTo)?.focus()}>
      {id
        ? <SubmitButton aria-label={`Try again: ${subject}`} className="button secondary sm">Try again</SubmitButton>
        : <SubmitButton className="button ghost sm">Try all again</SubmitButton>}
    </ActionForm>
  );
}

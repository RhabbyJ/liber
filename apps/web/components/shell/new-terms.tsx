"use client";

import { acceptTerms } from "../../server/account/settings";
import { ActionForm, SubmitButton } from "../ui/form";

/** At the bottom of every page until they have answered: their account is older than the terms. */
export function NewTerms() {
  return (
    <section aria-label="New terms" className="new-terms">
      <p>We have new <a className="link" href="/terms" target="_blank">terms</a> and a new <a className="link" href="/privacy" target="_blank">privacy policy</a>. Please read them before you go on.</p>
      <ActionForm action={acceptTerms}><SubmitButton className="button sm">I agree</SubmitButton></ActionForm>
    </section>
  );
}

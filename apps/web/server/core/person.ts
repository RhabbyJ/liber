import { PERSON_FIELD, PERSON_HEADER } from "../../lib/whose-tab";
import { AppError } from "./errors";

/**
 * A page can still be open that was made for somebody else, who used this browser before. What it sends must not end up
 * in the account that is logged in now. A page that does not say whom it was made for has only just been loaded.
 */
function sameAs(userId: string, madeFor: FormDataEntryValue | null) {
  if (typeof madeFor === "string" && madeFor && madeFor !== userId) {
    throw new AppError("OTHER_PERSON", "You're logged in with another account now. Load this page again.", { status: 409 });
  }
}

export const samePersonAsForm = (userId: string, form: FormData) => sameAs(userId, form.get(PERSON_FIELD));
export const samePersonAsRequest = (userId: string, headers: Headers) => sameAs(userId, headers.get(PERSON_HEADER));

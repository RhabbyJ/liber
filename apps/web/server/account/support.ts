import { cleanEmail } from "@liber/validators/src/account";

/** The one mailbox where people reach a person at LiberDoor, LIBER_SUPPORT_EMAIL. Null while nobody reads one. */
export function supportEmail(env: Readonly<Record<string, string | undefined>> = process.env) {
  return cleanEmail(env.LIBER_SUPPORT_EMAIL ?? "");
}

/** The end of a sentence that needs a person: "Write to help@liber.example." Empty while nobody reads a mailbox. */
export function writeToUs() {
  const address = supportEmail();
  return address ? ` Write to ${address}.` : "";
}

import type { Check } from "../../server/identity/check";

/** Where somebody stands, in a few words, and what the way to their ID check is called. */
export function checkText(status: Check["status"] | undefined, on: string | null): { action: string; text: string } {
  switch (status) {
    case "PAID": return { action: "Finish", text: "Paid. Show your ID to finish." };
    case "PROCESSING": return { action: "Open", text: "Stripe is checking your ID" };
    case "FAILED": return { action: "Open", text: "It didn't work yet" };
    case "OTHER_NAME": return { action: "Open", text: "Your ID shows another name" };
    default: return on ? { action: "Open", text: `Verified on ${on}` } : { action: "Start", text: "Not verified yet" };
  }
}

/** Why Stripe could not verify an ID, by its code, and what helps. */
const PROBLEMS: Record<string, string> = {
  abandoned: "The check was closed before it was done.",
  consent_declined: "Stripe needs your consent to check your ID. Without it we can't verify you.",
  country_not_supported: "Stripe can't check IDs from that country. Try a US driver's license, state ID or passport.",
  device_not_supported: "That device has no camera Stripe can use. Try it on your phone.",
  document_expired: "That ID has expired. Use one that is still valid.",
  document_type_not_supported: "That kind of document doesn't count. Use a driver's license, state ID or passport.",
  selfie_document_missing_photo: "That ID has no photo of you on it. Use a driver's license, state ID or passport.",
  selfie_face_mismatch: "The selfie didn't look like the photo on the ID.",
  under_supported_age: "You have to be an adult for this check.",
};

export const problemText = (code: string | null) => PROBLEMS[code ?? ""]
  ?? (code?.startsWith("selfie") ? "The selfie couldn't be used. Look straight into the camera, in good light." : "The photos of your ID couldn't be read. Lay it flat, in good light, without glare.");

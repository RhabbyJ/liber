import { currentPerson, PERSON_HEADER } from "./whose-tab";

/** One suggestion for a typed address. */
export type AddressOption = { city: string; label: string; street: string; zip: string };
export type AddressAnswer =
  | { hits: AddressOption[]; kind: "hits" }
  /** A ZIP code of another county. */
  | { kind: "outside" }
  /** The lookup does not work now: `message` says why, and the address can still be typed. */
  | { kind: "refused"; message: string };

/** Asks for addresses that begin like this text. Throws only when it was called off. */
export async function lookUpAddress(text: string, signal: AbortSignal): Promise<AddressAnswer> {
  const response = await fetch("/api/property/addresses", {
    body: JSON.stringify({ text }), headers: { "Content-Type": "application/json", [PERSON_HEADER]: currentPerson() }, method: "POST", signal,
  }).catch((error: unknown) => {
    if (signal.aborted) throw error;
    return null;
  });
  const answer = await response?.json().catch(() => null) as { error?: string; hits?: AddressOption[]; outside?: boolean } | null | undefined;
  signal.throwIfAborted();
  if (response?.ok && answer?.hits) return answer.outside ? { kind: "outside" } : { hits: answer.hits, kind: "hits" };
  const offline = !response || !navigator.onLine;
  return { kind: "refused", message: offline ? "You're offline. Addresses can't be looked up." : answer?.error ?? "Addresses can't be looked up right now." };
}

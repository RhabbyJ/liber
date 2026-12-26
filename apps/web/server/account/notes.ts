import type { SignupRole } from "@liber/validators/src/account";
import { cookies } from "next/headers";
import { seal, sign, unseal } from "./sealed";

/**
 * Somebody who gave us their address and now has a code in their mail. Kept in their browser, so a reload goes on where
 * they were and no address ever stands in a URL. It looks the same whether the address has an account or not.
 */
export type Waiting = {
  email: string;
  kind: "recovery" | "signup";
  /** Which password the account has while it is the one typed here, see passwordMark(). */
  mark: string;
  name?: string;
  /** Where they were going. */
  next?: string;
  role?: SignupRole;
  /** When the last code went out. */
  sent: number;
};

const DAY = 24 * 60 * 60;
const WAITING = { name: "liber-code", seconds: DAY };
/** After a code or link from the mail proved that the mailbox is theirs, they may choose a password this long. */
const RESET = { name: "liber-new-password", seconds: 30 * 60 };
/** Addresses that have logged in on this browser before, so a stranger's wrong tries never count against it. */
const KNOWN = { name: "liber-known", seconds: 365 * DAY };
const KNOWN_ADDRESSES = 5;

const options = (maxAge: number) => ({ httpOnly: true, maxAge, path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" }) as const;
const value = async (name: string) => (await cookies()).get(name)?.value;

export const waiting = async () => unseal<Waiting>("waiting", await value(WAITING.name));

export async function wait(note: Waiting) {
  // A browser drops a cookie above 4 KB. A long way back is worth less than the code page.
  const kept = { ...note, next: note.next && note.next.length <= 500 ? note.next : undefined };
  (await cookies()).set(WAITING.name, seal("waiting", kept, WAITING.seconds), options(WAITING.seconds));
}

/** Whose password may be chosen without the old one. `token` proves it, and is used up together with the new password. */
export type NewPassword = { token?: string; userId: string };

export async function allowNewPassword({ token, userId }: NewPassword) {
  (await cookies()).set(RESET.name, seal("new-password", { token, userId }, RESET.seconds), options(RESET.seconds));
}

export const newPasswordFor = async () => unseal<NewPassword>("new-password", await value(RESET.name));

/** Nothing is left to finish in this browser. */
export async function forget() {
  const store = await cookies();
  for (const { name } of [WAITING, RESET]) if (store.has(name)) store.delete(name);
}

/** Somebody has been inside with this browser before. */
export const hasLoggedIn = (store: { has: (name: string) => boolean }) => store.has(KNOWN.name);

const known = async () => (await value(KNOWN.name))?.split(".").filter(Boolean) ?? [];

export const isKnownHere = async (email: string) => (await known()).includes(sign("known", email));

export async function rememberHere(email: string) {
  const mine = sign("known", email);
  const others = (await known()).filter((mark) => mark !== mine);
  (await cookies()).set(KNOWN.name, [mine, ...others].slice(0, KNOWN_ADDRESSES).join("."), options(KNOWN.seconds));
}

import type { SignupRole } from "@liber/validators/src/account";

/** What somebody typed on one sign-in page already stands on the next one. Only in this tab, and never a password. */
const KEY = "liber-typed";
type Typed = {
  email?: string;
  name?: string;
  /** Counts only where the same was `asked` for: a link for sellers means more than what was chosen before. */
  role?: { asked?: SignupRole; chosen: SignupRole };
};

export function typed(): Typed {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Typed;
  } catch {
    return {};
  }
}

export function keepTyped(more: Typed) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...typed(), ...more }));
  } catch { /* A browser may not let us. Then it is typed again. */ }
}

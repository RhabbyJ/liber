import type { ActionResult } from "../../lib/action-result";
import { Refusal } from "../ui/form";
import { AuthLink } from "./auth-link";

type Way = { href: string; label: string };

const NEW_CODE: Way = { href: "/forgot-password", label: "Get a new code" };
const WAYS: Record<string, Way> = { NOT_WAITING: { href: "/login", label: "Log in" }, OLD_LINK: NEW_CODE, TOO_LATE: NEW_CODE };

/** For a sign-in form: what is not said beside a field already, with the way out next to it. */
export function refused(refusal: Extract<ActionResult<never>, { ok: false }>, ways = WAYS) {
  if (Object.keys(refusal.errors ?? {}).length) return null;
  const way = ways[refusal.code];
  return <Refusal action={way ? <AuthLink href={way.href}>{way.label}</AuthLink> : undefined} refusal={refusal} />;
}

import Link from "next/link";
import type { ActionResult } from "../../lib/action-result";
import { useOnline } from "../../lib/online";
import { Icon } from "../icon";
import { needsLoading, toastRefusal } from "../ui/toast";
import styles from "./trouble.module.css";

export type Refusal = Extract<ActionResult<never>, { ok: false }>;

/** For somebody who has gone to another page: there it has to say what it is about. Without an answer nobody knows whether it worked. */
export function sayRefusal({ code, message }: Refusal, about: string) {
  toastRefusal({ code, message: code === "UNANSWERED" ? message : `${about} ${message}` });
}

/** Sending the same once more does no harm to a profile, so nobody has to find out first whether it worked. */
export const unanswered = (refusal: Refusal): Refusal => (refusal.code === "UNANSWERED" && !refusal.offline ? { ...refusal, message: "LiberDoor didn't answer. Try again." } : refusal);

/** The page shows what is no longer so, or belongs to somebody else by now. Trying again does not help. */
export const isOutOfDate = (refusal: Refusal | null) => refusal?.code === "OUT_OF_DATE" || needsLoading(refusal?.code ?? "");

/** Why something was not saved, right where the next press is. Whose session has ended logs in beside this page, so nothing is lost. */
export function Trouble({ onRetry, refusal }: { onRetry?: () => void; refusal: Refusal }) {
  const isOnline = useOnline();
  const { code, message, offline } = refusal;
  if (offline && isOnline) return null;
  const retry = isOutOfDate(refusal) ? { label: "Load page", onClick: () => location.reload() } : onRetry && { label: "Try again", onClick: onRetry };
  return (
    <p className={`field-error ${styles.trouble}`} role="alert">
      <span className={styles.said}><Icon name="info" size={16} /><span>{message}</span></span>
      {code === "SIGNED_OUT" ? <a className="button ghost sm" href="/login?next=/buyer/profile" target="_blank">Log in</a>
        : code === "ID_CHECK" ? <Link className="button sm" href="/account/identity?next=/buyer/profile">Verify my ID</Link>
        : retry ? <button className="button ghost sm" onClick={retry.onClick} type="button">{retry.label}</button> : null}
    </p>
  );
}

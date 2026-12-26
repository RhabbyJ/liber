import { FORGOT_CODE_PAGE } from "../../server/account/codes";
import { waiting } from "../../server/account/notes";
import { CODE_PAGE } from "../../server/account/sign-up";
import { AuthLink } from "./auth-link";
import styles from "./fields.module.css";

/** For somebody who closed the code page, of a sign-up or a new password: the way back to it. */
export async function WaitingCode() {
  const note = await waiting();
  if (!note) return null;
  return <div className={styles.foot}><p>Got a code by email? <AuthLink href={note.kind === "signup" ? CODE_PAGE : FORGOT_CODE_PAGE}>Enter it</AuthLink></p></div>;
}

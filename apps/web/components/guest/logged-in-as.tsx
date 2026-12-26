import { getSessionUser } from "../../server/session";
import { UseAnotherAccount } from "../auth/log-out-form";
import styles from "./message-page.module.css";

/** The last line of a <MessagePage> about something that may belong to another account of the same person. */
export async function LoggedInAs() {
  const user = await getSessionUser().catch(() => null);
  return user ? <div className={`meta ${styles.who}`}>You&apos;re logged in as <strong>{user.email}</strong>. <UseAnotherAccount /></div> : null;
}

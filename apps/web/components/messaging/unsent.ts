import { currentPerson } from "../../lib/whose-tab";

/** Everything Messages keeps on this computer is called "liber-chat:<person>:draft:<chat>" or "liber-chat:<person>:out:<message>". */
export const PREFIX = "liber-chat:";

/** Whether the person of this tab has written something here that was not sent. A file of its own, because the frame asks on every page. */
export function isWaiting() {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith(`${PREFIX}${currentPerson()}:out:`));
  } catch {
    return false; // The storage can be switched off.
  }
}

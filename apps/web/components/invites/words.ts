import type { DealRole, DealState } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { placeText } from "../../lib/home-text";

/** No line breaks inside "Unit 4" and "CA 91104". */
const together = (text: string) => text.replace(/, (\S+) (\S+)$/, ", $1\u00a0$2");

/** "1248 Sample Grove, Pasadena, CA 91104", or what kind of home it is where, while it has no address. */
export function whereText(home: Pick<HomeFacts, "address" | "city" | "name" | "state" | "zip">) {
  const place = placeText(home);
  return home.address && place ? `${together(home.address)}, ${together(place)}` : home.name;
}

/** An invite that nobody has answered and nobody can answer now. Its time stands still, and `name` is the other person's. */
export function holdText(state: DealState, role: DealRole, name: string) {
  const cause = state.kind === "hold" ? state.cause : undefined;
  if (role === "BUYER") {
    return cause === "profile" ? "Your profile is hidden. Once you've changed it and we've looked at it, you'll have at least a day to reply."
      : "This invite is on hold. You'll have at least a day to reply once the hold is lifted.";
  }
  if (cause === "home") return `This home has to be verified again. ${name} will then have at least a day to reply.`;
  if (cause === "account") return `Your seller account is on hold. ${name} will have at least a day to reply once the hold is lifted.`;
  return `${name} will have at least a day to reply once the hold is lifted.`;
}

/** Has to stand where an invite is sent and where it is answered, once each. */
export const MANUAL_ONLY = "This is a manual invite only. It is not an offer, escrow instruction, funds custody, or automated transaction.";

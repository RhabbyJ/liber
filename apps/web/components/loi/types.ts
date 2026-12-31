/** Where a letter stands for the person looking at it. */
export type LetterState =
  | "aligned"
  /** One of the two said that there is a contract now. */
  | "contract"
  | "declined"
  /** Nobody answered within 48 hours. */
  | "expired"
  /** Both agreed, and then one of the two said that it fell through. */
  | "fell"
  /** It is this person's turn to answer. */
  | "mine"
  /** One of the two said that the sale has closed. */
  | "sold"
  /** Something outside the letter ended it: the conversation is over, or the home changed. */
  | "stopped"
  /** The other person has to answer. */
  | "theirs"
  /** The buyer is still writing it. Nobody else knows. */
  | "unsent"
  | "withdrawn";

/** What both agreed on still stands. */
export type AgreedState = "aligned" | "contract" | "sold";
export const isAgreed = (state: LetterState): state is AgreedState => state === "aligned" || state === "contract" || state === "sold";

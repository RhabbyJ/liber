/** Where a letter stands for the person looking at it. */
export type LetterState =
  | "aligned"
  | "declined"
  /** Nobody answered within 48 hours. */
  | "expired"
  /** It is this person's turn to answer. */
  | "mine"
  /** Something outside the letter ended it: the conversation is over, or the home changed. */
  | "stopped"
  /** The other person has to answer. */
  | "theirs"
  /** The buyer is still writing it. Nobody else knows. */
  | "unsent"
  | "withdrawn";

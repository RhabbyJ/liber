import { BADGE_ENDINGS, isOurMistake } from "@liber/validators";

/** A ready-made reason. `hint` says what choosing it means, once it is chosen. */
export type Reason = { hint?: string; label: string; value: string };

/** The reasons for a <DecideButton>, as they stand in the rules. */
export const reasonsFrom = (list: readonly { label: string; value: string }[], hint?: (value: string) => string | undefined): Reason[] =>
  list.map(({ label, value }) => ({ hint: hint?.(value), label, value }));

/** For ending a badge. `again`: the document behind it can be looked at once more, which is what a mistake of ours means. */
export const badgeEndings = (again: boolean) =>
  reasonsFrom(BADGE_ENDINGS.filter(({ value }) => again || !isOurMistake(value)), (value) => (isOurMistake(value) ? "Its document goes back to the desk." : undefined));

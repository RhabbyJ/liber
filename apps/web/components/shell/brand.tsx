import { WORDMARK_BOX, WORDMARK_DOORS, WORDMARK_LETTERS } from "../../lib/brand";

/** The name as it is drawn. Whatever holds it says the name for people who can't see it. */
export function Wordmark() {
  const { height, width, x, y } = WORDMARK_BOX;
  return (
    <svg aria-hidden="true" className="wordmark" viewBox={`${x} ${y} ${width} ${height}`}>
      <path d={WORDMARK_LETTERS} fill="currentColor" />
      <path className="wordmark-doors" d={WORDMARK_DOORS} />
    </svg>
  );
}

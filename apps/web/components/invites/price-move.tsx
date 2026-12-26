import type { HomeFacts } from "../../lib/home-facts";
import { priceMove } from "../../lib/home-text";

/** Under the price of an invited home: what it has done since the buyer was invited. Nothing when it is the same. */
export function PriceMove({ home }: { home: Pick<HomeFacts, "price" | "priceAtInvite"> }) {
  const move = priceMove(home);
  return move ? <p><span className="mark" data-tone={move.down ? undefined : "off"}>{move.text}</span></p> : null;
}

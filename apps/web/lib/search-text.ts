import { inSentence } from "./format";
import { fitCount, markOf, missText, type MatchLine } from "./match";

/** The one wish a home misses: by how much, or what the buyer wants instead. */
function whyNot(line: MatchLine) {
  // The places stand on the card already.
  if (line.key === "area") return line.near ? "Just outside their area" : "Your home is in another place";
  return missText(line) ?? `Wants ${inSentence(line.lacks ?? line.wish)}`;
}

const FACTS: Partial<Record<MatchLine["key"], string>> = {
  area: "Location", baths: "Baths", beds: "Beds", budget: "Price", condition: "Condition", lot: "Lot size", must: "Features", size: "Size", type: "Home type", year: "Year built",
};

/** `mild`: the one thing it misses is no fault, it costs less than the buyer would spend. */
export type Fit = { fits: boolean; mild?: true; text: string };

/** The line on a card that says how the seller's home fits this buyer. What the home does not state is named, never held against it. */
export function fitText(lines: MatchLine[]): Fit | null {
  const { fits, unknown, wishes } = fitCount(lines);
  // Nothing to compare: the buyer is open to anything, or the home states nothing they ask about.
  if (unknown === wishes) return null;
  const misses = lines.filter(({ result }) => result === "misses");
  if (misses.length === 1) return { fits: false, ...(markOf(misses[0]!)?.icon === "minus" && { mild: true }), text: whyNot(misses[0]!) };
  if (misses.length) return { fits: false, text: `Fits ${fits} of ${wishes} wishes` };
  if (!unknown) return { fits: true, text: "Fits every wish" };
  const missing = lines.find(({ result }) => result === "unknown")!;
  return { fits: true, text: `Fits · ${unknown === 1 ? `${FACTS[missing.key]} not stated` : `${unknown} facts not stated`}` };
}

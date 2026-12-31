import { inSentence, listOf, phraseOf } from "./format";
import { fitCount, markOf, missText, type MatchLine } from "./match";

/** The one wish a home misses: by how much, or what the buyer wants instead. */
function whyNot(line: MatchLine) {
  // The places stand on the card already.
  if (line.key === "area") return line.near ? "Just outside their area" : "Your home is in another place";
  return missText(line) ?? `Wants ${wanted(line)}`;
}

const wanted = ({ lacks, wish }: MatchLine) => inSentence(lacks ?? wish);

/** So many reasons fit on the two lines of a card. */
const REASONS = 3;

/** "$185,000 over their budget and 2 beds too few", "1 bed too few, wants condo and garage", with the place at the end. */
function whyNotAll(misses: MatchLine[]) {
  const area = misses.find(({ key }) => key === "area");
  const others = misses.filter((line) => line !== area);
  const [numbers, wants] = [others.flatMap((line) => missText(line) ?? []), others.filter((line) => !missText(line)).map((line, index) => (index ? wanted(line) : whyNot(line)))];
  const reasons = [...numbers, ...wants];
  const said = phraseOf(reasons.length > REASONS ? [...reasons.slice(0, REASONS - 1), `${reasons.length - REASONS + 1} more`] : reasons);
  return area ? `${said}, ${area.near ? "just outside their area" : "in another place"}` : said;
}

const FACTS: Partial<Record<MatchLine["key"], string>> = {
  area: "location", baths: "baths", beds: "bedrooms", budget: "price", condition: "condition", lot: "lot size", must: "features", size: "size", type: "type", year: "year built",
};

/**
 * `mild`: the one thing it misses is no fault, it costs less than the buyer would spend. `unstated`: what this buyer asks about
 * and the home does not say.
 */
export type Fit = { fits: boolean; mild?: true; text: string; unstated?: string[] };

/** The line on a card that says how the seller's home fits this buyer. What the home does not state is never held against it. */
export function fitText(lines: MatchLine[]): Fit | null {
  const { unknown, wishes } = fitCount(lines);
  // Nothing to compare: the buyer is open to anything, or the home states nothing they ask about.
  if (unknown === wishes) return null;
  const misses = lines.filter(({ result }) => result === "misses");
  if (misses.length === 1) return { fits: false, ...(markOf(misses[0]!)?.icon === "minus" && { mild: true }), text: whyNot(misses[0]!) };
  if (misses.length) return { fits: false, text: whyNotAll(misses) };
  if (!unknown) return { fits: true, text: "Fits every wish" };
  return { fits: true, text: "Fits", unstated: lines.flatMap(({ key, result }) => (result === "unknown" && FACTS[key] ? [FACTS[key]] : [])) };
}

/** Said once above all of them: what the home does not state, and how many of these buyers ask about it. */
export function unstatedText(fits: (Fit | null)[]) {
  const some = fits.flatMap((fit) => (fit?.unstated?.length ? [fit.unstated] : []));
  if (!some.length) return null;
  return `${some.length} of these buyers ${some.length === 1 ? "asks" : "ask"} for the ${listOf([...new Set(some.flat())])}, which your home doesn't state.`;
}

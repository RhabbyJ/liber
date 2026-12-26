import { fitCount, howFarOff, type MatchLine } from "../../lib/match";

const extras = (lines: MatchLine[]) => lines.reduce((sum, { nice = 0 }) => sum + nice, 0);

/**
 * The better fit first: how far off it is, then how many wishes are known to fit, and last what is nice to have. The
 * search begins with the same three (server/search/demand-query.ts).
 */
export const betterFit = (one: MatchLine[], other: MatchLine[]) =>
  howFarOff(one) - howFarOff(other) || fitCount(other).fits - fitCount(one).fits || extras(other) - extras(one);

/**
 * Which of a seller's homes suits one buyer better. Here it also counts what a home leaves open: a little for each wish,
 * the price and the place like a miss, and a wish about rooms for a piece of land that has none.
 */
export function betterHome(one: MatchLine[], other: MatchLine[]) {
  const open = (lines: MatchLine[]) => lines.reduce((sum, { key, result }) => sum + (result !== "unknown" ? 0 : key === "area" || key === "budget" ? 1 : 0.25), 0) - fitCount(lines).wishes;
  return howFarOff(one) + open(one) - howFarOff(other) - open(other) || betterFit(one, other);
}

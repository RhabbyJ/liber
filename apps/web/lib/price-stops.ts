/** Zillow's list prices: every stop is the same distance on the slider, and the steps grow with the price. */
export const PRICE_STOPS: readonly number[] = (() => {
  const stops = [0, 50_000];
  for (const [end, step] of [[500_000, 25_000], [1_000_000, 50_000], [2_000_000, 100_000], [5_000_000, 250_000], [10_000_000, 1_000_000]] as const) {
    while (stops.at(-1)! < end) stops.push(stops.at(-1)! + step);
  }
  return stops;
})();

/** The stop closest to an amount somebody typed. */
export function nearestStop(stops: readonly number[], amount: number) {
  return stops.reduce((best, stop, index) => (Math.abs(stop - amount) < Math.abs(stops[best]! - amount) ? index : best), 0);
}

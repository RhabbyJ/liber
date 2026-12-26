import { PRICE_STOPS } from "./price-stops";

/** How many buyers can pay from one price stop to another: [first stop, last stop, buyers]. No last stop means no upper end. */
export type DemandCurve = [first: number, last: number | null, buyers: number][];

/** For every price stop: how many buyers' budgets include it. */
export function buyersByPrice(curve: DemandCurve): number[] {
  // Each span adds its buyers where it begins and takes them away after its end.
  const steps = new Array<number>(PRICE_STOPS.length + 1).fill(0);
  for (const [first, last, buyers] of curve) {
    if (last !== null && last < first) continue; // the whole budget lies between two stops
    steps[Math.min(first, PRICE_STOPS.length)]! += buyers;
    if (last !== null) steps[last + 1]! -= buyers;
  }
  let now = 0;
  return PRICE_STOPS.map((_, index) => (now += steps[index]!));
}

/** How many buyers fit one home at any price in whole dollars: from each of these amounts on so many, until the next one. */
export type FitSteps = [from: number, buyers: number][];

export function fitsAt(steps: FitSteps, price: number) {
  let now = 0;
  for (const [from, buyers] of steps) if (from <= price) now = buyers;
  return now;
}

/** The highest price at which as many buyers as possible fit. */
export function mostFits(steps: FitSteps) {
  const counts = steps.map(([, buyers]) => buyers);
  const buyers = Math.max(0, ...counts);
  if (!buyers) return null;
  const last = counts.lastIndexOf(buyers);
  return { buyers, price: last + 1 < steps.length ? steps[last + 1]![0] - 1 : steps[last]![0] };
}

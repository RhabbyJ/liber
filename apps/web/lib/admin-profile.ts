// What a buyer profile said when it was hidden or reported, beside what it says now.
import type { BuyerFacts } from "./buyer-facts";
import { wishList } from "./home-text";

/** One thing a profile says, in the words people read. */
type Said = { key: string; label: string; value: string };
/** One side is empty for something that is new, or gone. */
export type ProfileChange = { before: string; key: string; label: string; now: string };

/** Kept with a report and with the decision to hide it. The text first: it is what a profile is hidden for most of the time. */
export const profileWords = (facts: BuyerFacts): Said[] => [
  ...(facts.bio ? [{ key: "bio", label: "Text", value: facts.bio }] : []), ...wishList(facts).map(({ key, label, value }) => ({ key, label, value })),
];

const isSaid = (one: Partial<Said> | null): one is Said => [one?.key, one?.label, one?.value].every((part) => typeof part === "string");

/** The buyer's own words among what was kept, if there were any. */
export const keptText = (kept: unknown) => (Array.isArray(kept) ? kept.filter(isSaid).find(({ key }) => key === "bio")?.value : undefined);

/** `kept` is what was written down then. Nothing is known about a profile that was hidden before that began. */
export function profileChanges(kept: unknown, now: Said[]): ProfileChange[] | null {
  if (!Array.isArray(kept)) return null;
  const [then, today] = [kept.filter(isSaid), now].map((list) => new Map(list.map((one) => [one.key, one])));
  return [...new Map([...then, ...today]).values()]
    .map(({ key, label }) => ({ before: then.get(key)?.value ?? "", key, label, now: today.get(key)?.value ?? "" }))
    .filter((one) => one.before !== one.now);
}

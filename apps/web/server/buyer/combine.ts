import { HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, valuesOf, type BuyerInput } from "@liber/validators";

/** Two numbers that are one answer: "from 700,000 up to 850,000". */
const RANGES: (keyof BuyerInput)[][] = [["budgetMin", "budgetMax"], ["lotSizeMin", "lotSizeMax"], ["squareFeetMin", "squareFeetMax"]];
/** Lists have the order people know them in, whichever window added what. Only the order of the places means something. */
const ORDER: Partial<Record<keyof BuyerInput, readonly string[]>> = {
  conditions: valuesOf(HOME_CONDITIONS), homeTypes: valuesOf(HOME_TYPES), mustHaves: valuesOf(HOME_FEATURES), niceToHaves: valuesOf(HOME_FEATURES),
};

/**
 * All answers once a page's changes are in. `before` is the part as that page had it from the server: what is still the
 * same was not touched there, and what another window did to it since stays. A list takes over what was added to it and
 * what was taken away. Without a `before` the part counts as it was sent.
 */
export function combine(stored: BuyerInput, now: Partial<BuyerInput>, before: Partial<BuyerInput> | null): BuyerInput {
  const changes = (Object.keys(now) as (keyof BuyerInput)[]).flatMap((field) => {
    const answer = RANGES.find((range) => range.includes(field)) ?? [field];
    if (before && answer.every((one) => isSame(now[one], before[one]))) return [];
    return [[field, before && Array.isArray(now[field]) ? listOf(field, stored, now, before) : now[field]]];
  });
  const answers = { ...stored, ...(Object.fromEntries(changes) as Partial<BuyerInput>) };
  // One window made it a must, another one had it as nice to have.
  return { ...answers, niceToHaves: answers.niceToHaves.filter((feature) => !answers.mustHaves.includes(feature)) };
}

function listOf(field: keyof BuyerInput, ...[stored, now, before]: Partial<BuyerInput>[]) {
  const [kept, here, had] = [stored, now, before].map((answers) => (answers![field] ?? []) as string[]) as [string[], string[], string[]];
  const list = [...here.filter((one) => kept.includes(one) || !had.includes(one)), ...kept.filter((one) => !had.includes(one) && !here.includes(one))];
  return ORDER[field]?.filter((value) => list.includes(value)) ?? list;
}

const isSame = (one: unknown, other: unknown) => JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

import { prisma } from "@liber/db";
import type { HomeType } from "@liber/validators";
import { count, type Limit } from "../core/limit";
import { reportError } from "../core/report";
import { checkedId } from "../identity/checked";
import { isSamePlace, type Place } from "./place";
import { COLUMNS, recordOf, refusedWith, type HomeRecord } from "./records-answer";

// Melissa gives 1,000 credits a month for nothing, and everything above costs money. Nobody can use up the month in a day.
const PER_PERSON = { max: 10, name: "home-records", per: 86_400 };
const PER_DAY = { max: 100, name: "home-records-all", per: 86_400 };
const PER_MONTH = { max: 950, name: "home-records-month", per: 30 * 86_400 };
/** An account costs nothing, so those without a checked ID together never use up what the others need to be verified. */
const UNCHECKED = [{ max: 60, name: "home-records-unchecked", per: 86_400 }, { max: 600, name: "home-records-unchecked-month", per: 30 * 86_400 }] as const;
const FRESH_MS = 6 * 3_600_000;
const MOST_KEPT = 300;
const kept = new Map<string, { at: number; record: HomeRecord | null }>();

/**
 * What the county has on file about an address: facts, so the seller only has to check them, and the owner, for the admin who
 * checks the home. Null when there is nothing: without a key, for an address the records do not know, when they answer with
 * another one, when it takes too long, or when enough was asked. Nothing depends on it.
 */
export async function lookUpRecords(userId: string, place: Place, type: HomeType): Promise<HomeRecord | null> {
  const key = process.env.MELISSA_LICENSE_KEY?.trim();
  if (!key) return null;
  const address = [place.addressLine1, place.addressLine2].filter(Boolean).join(" ");
  const name = `${address}|${place.city}|${place.zip}|${type}`.toLowerCase();
  const known = kept.get(name);
  if (known && Date.now() - known.at < FRESH_MS) return known.record;
  if (!(await count(PER_PERSON, userId)).allowed) return null;
  for (const rule of [...(await checkedId(prisma, userId) ? [] : UNCHECKED), PER_DAY, PER_MONTH]) if (!await isLeft(rule)) return null;
  try {
    const found = await ask(key, address, `${place.city}, CA ${place.zip}`, type);
    const { street = "", zip = "" } = found?.place ?? {};
    const record = street && await isSamePlace(prisma, { ...place, addressLine1: street, addressLine2: null, zip }, place) ? found : null;
    if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(name, { at: Date.now(), record });
    return record;
  } catch (error) {
    await reportError("Public records could not be read.", error);
    return null;
  }
}

/** Counts one look-up for everybody. Somebody hears once a day that there are none left: from then on homes wait for an admin. */
async function isLeft(rule: Limit) {
  if ((await count(rule, "everybody")).allowed) return true;
  if ((await count({ max: 1, name: `${rule.name}-told`, per: 86_400 }, "everybody")).allowed) await reportError("The look-ups in public records are used up.", new Error(rule.name));
  return false;
}

async function ask(key: string, street: string, town: string, type: HomeType) {
  const query = new URLSearchParams({ cols: COLUMNS, ff: `${street}, ${town}`, format: "json", id: key });
  const response = await fetch(`https://property.melissadata.net/v4/WEB/LookupProperty?${query}`, { cache: "no-store", signal: AbortSignal.timeout(4_000) })
    // The address of the request holds the key, and some errors name it.
    .catch((error: unknown) => { throw new Error(`Public records could not be reached: ${error instanceof Error ? error.name : "unknown"}.`); });
  if (!response.ok) throw new Error(`Public records answered ${response.status}.`);
  const body: unknown = await response.json().catch(() => null);
  const refused = refusedWith(body);
  if (refused) throw new Error(`Public records refused with ${refused}.`);
  return recordOf(body, type);
}

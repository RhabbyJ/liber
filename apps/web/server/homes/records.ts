import type { HomeType } from "@liber/validators";
import { count } from "../core/limit";
import { reportError } from "../core/report";
import type { Place } from "./place";
import { foundNothing, recordOf, type HomeRecord } from "./records-answer";

// Every lookup costs money.
const PER_PERSON = { max: 20, name: "home-records", per: 86_400 };
const PER_DAY = { max: 300, name: "home-records-all", per: 86_400 };
const FRESH_MS = 6 * 3_600_000;
const MOST_KEPT = 300;
const kept = new Map<string, { at: number; record: HomeRecord | null }>();

/**
 * Facts for a home that is being added, so its seller only has to check them. Null when there are none: without a key,
 * for an address the records do not know, when it takes too long, or when enough was asked today. Nothing depends on it.
 */
export async function lookUpRecords(userId: string, place: Place, type: HomeType): Promise<HomeRecord | null> {
  const key = process.env.ATTOM_API_KEY?.trim();
  if (!key) return null;
  const address = [place.addressLine1, place.addressLine2].filter(Boolean).join(" ");
  const name = `${address}|${place.zip}|${type}`.toLowerCase();
  const known = kept.get(name);
  if (known && Date.now() - known.at < FRESH_MS) return known.record;
  for (const [rule, who] of [[PER_PERSON, userId], [PER_DAY, "everybody"]] as const) if (!(await count(rule, who)).allowed) return null;
  try {
    const record = await ask(key, address, `${place.city}, CA ${place.zip}`, type);
    if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(name, { at: Date.now(), record });
    return record;
  } catch (error) {
    await reportError("Public records could not be read.", error);
    return null;
  }
}

async function ask(key: string, address1: string, address2: string, type: HomeType) {
  const base = (process.env.ATTOM_BASE_URL?.trim() || "https://api.gateway.attomdata.com").replace(/\/$/, "");
  const response = await fetch(`${base}/propertyapi/v1.0.0/property/basicprofile?${new URLSearchParams({ address1, address2 })}`, {
    cache: "no-store", headers: { Accept: "application/json", apikey: key }, signal: AbortSignal.timeout(4_000),
  });
  const body: unknown = await response.json().catch(() => null);
  if (foundNothing(body)) return null;
  if (!response.ok) throw new Error(`Public records answered ${response.status}.`);
  return recordOf(body, type);
}

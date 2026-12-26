import { prisma } from "@liber/db";
import { dayKey } from "../../lib/format";
import { SHOWN_A_DAY } from "../../lib/search-answer";

/**
 * Notes which buyers a seller is about to see, and answers which of them may be shown: whoever was seen today already, and
 * the first of the others until the day's number is reached.
 */
export async function showBuyers(sellerId: string, buyerProfileIds: string[], now = new Date()): Promise<Set<string>> {
  if (!buyerProfileIds.length) return new Set();
  const day = dayKey(now);
  const [today] = await prisma.$queryRaw<{ ids: string[] }[]>`
    INSERT INTO public."BuyersShown" AS shown ("sellerId", day, ids) VALUES (${sellerId}::uuid, ${day}::date, ${buyerProfileIds}::text[])
    ON CONFLICT ("sellerId", day) DO UPDATE SET ids = shown.ids || ARRAY(
      SELECT buyer.id FROM unnest(EXCLUDED.ids) WITH ORDINALITY AS buyer(id, place) WHERE buyer.id <> ALL (shown.ids)
      ORDER BY buyer.place LIMIT greatest(0, ${SHOWN_A_DAY}::integer - cardinality(shown.ids)))
    RETURNING ids`;
  const seen = new Set(today!.ids);
  return new Set(buyerProfileIds.filter((id) => seen.has(id)));
}

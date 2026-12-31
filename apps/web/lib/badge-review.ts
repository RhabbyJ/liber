import type { Badge } from "@liber/validators";

/** A paper about money is enough for homes up to some price; a photo ID is not about that. */
export const isAboutMoney = ({ badge }: { badge: Badge }) => badge !== "VERIFIED_IDENTITY";

/** Whether a paper that is enough for homes up to `covers` speaks for this price too. Null: nobody said an amount, on either side. */
export const isCovered = (covers: number | null, price: number | null) => covers === null || price === null || covers >= price;

/** That many days after a day like "2027-03-24". Such days compare like words. */
const daysAfter = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The last day a paper can count that was approved on that day. Its rule is in BUYER_DOCUMENTS. */
export const longestDay = (approved: string, { days }: { days: number }) => daysAfter(approved, days);

/** Until when it counts: the day it says itself, but never longer than it can. */
export const lastDay = (longest: string, written: string | null | undefined) => (written && written < longest ? written : longest);

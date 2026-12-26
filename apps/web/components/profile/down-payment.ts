import { LOWEST_PRICE } from "@liber/validators";

// The down payment in dollars and as a share of the highest price, in percent. Only the dollars are stored.

/** While somebody is still typing "850,000" there is no price to take a share of. */
const isPrice = (price: number | null): price is number => price !== null && price >= LOWEST_PRICE;

/** More than the price is no share of it: the price has a zero too few, and once it is right the dollars that were typed stay. */
export const shareOf = (dollars: number | null, price: number | null) => (dollars && isPrice(price) && dollars <= price ? (dollars / price) * 100 : null);
export const dollarsOf = (share: number | null, price: number | null) => (share && isPrice(price) ? Math.round((share / 100) * price) : null);

/** "20", "3.5", "16.7": two decimals only where it has no more than that. */
export function shareText(share: number) {
  const hundredths = Math.round(share * 100);
  return String(Math.abs(share * 100 - hundredths) < 1e-6 ? hundredths / 100 : Math.round(share * 10) / 10);
}

/** What was typed into the box for percent. "3,5" is three and a half in most of the world, and "170,000" are dollars. */
export const amountIn = (text: string) => Number(/^\d{0,2},\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replaceAll(",", "")) || null;

/**
 * What was typed into the box for dollars, as percent: "20%" at once, "20" when the box is left, because nobody puts 20
 * dollars down. Null for everything else.
 */
export function percentIn(text: string, isLeft: boolean) {
  const [, amount, sign] = /^[\s$]*(\d+(?:\.\d*)?|\.\d+)\s*(%?)\s*$/.exec(text) ?? [];
  return amount && Number(amount) && (sign || (isLeft && Number(amount) <= 100)) ? Number(amount) : null;
}

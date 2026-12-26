import { LOI_MAX_CENTS, LOI_MAX_RATE, type LoiAmount } from "@liber/validators/src/loi-terms";
import { countOf } from "../../lib/format";
import { groupDigits } from "../../lib/number-input";

/**
 * What people type into a letter: "45", "2 weeks", "1.2M", "$1,250,000.50", "2.5%", and "1.250.000,50" or "2,5" as most of
 * the world writes them. Every reader answers null when nothing is there, and undefined when nobody can tell what is meant.
 * Nothing is guessed silently: the field shows how it was understood.
 */
type Read<T> = T | null | undefined;

const SUM_TEXT = /^\$?\s*([\d.,\s]*\d[.,]?)\s*(k|m|mil|million|thousand)?\s*(?:\$|dollars?|usd)?$/i;
const PERCENT_TEXT = /^(\d+(?:[.,]\d*)?|[.,]\d+)\s*(?:%|percent|pct)?$/i;
const DAYS_TEXT = /^(\d{1,4})\s*(?:calendar\s+)?(d|days?|w|wks?|weeks?|mos?|months?)?$/i;
const YEARS_TEXT = /^(\d{1,3}(?:[.,]\d+)?)\s*(y|yrs?|years?|mos?|months?)?$/i;
const NONE_TEXT = /^(?:-|no|none|n\/a|waived?)$/i;
const point = (number: string) => Number(number.replace(",", "."));

/** The number in "1,250,000.50", "1 250 000" or "1.250.000,50". `short` stands in front of a "k" or an "M". */
function numberIn(text: string, short: boolean) {
  // Nobody means one dollar and 250 thousandths. One million and a quarter is "1.250M".
  if (!short && /^\d{1,3}([. ])\d{3}(?:\1\d{3})*(?:,\d{0,2})?$/.test(text)) return point(text.replace(/[. ]/g, ""));
  if (short && /^\d+,\d{1,2}$/.test(text)) return point(text);
  if (!/^(?:(?:\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(text) || (!short && /\.\d{3,}$/.test(text))) return undefined;
  return Number(text.replace(/[, ]/g, ""));
}

/** An amount of money, in cents. */
export function typedCents(text: string): Read<number> {
  const clean = text.trim().replace(/\s/g, " ");
  if (!clean) return null;
  const [, number, unit] = SUM_TEXT.exec(clean) ?? [];
  const sum = number ? numberIn(number, Boolean(unit)) : undefined;
  return sum === undefined ? undefined : Math.round(sum * (!unit ? 1 : /^(?:k|thousand)$/i.test(unit) ? 1_000 : 1_000_000) * 100);
}

/** A percentage in hundredths of a percent, with `fine` to a tenth of that: 6.125% is 612.5. A comma is a point here: "6,5" is six and a half. */
export function typedBps(text: string, { fine = false, most = 10_000 } = {}): Read<number> {
  const clean = text.trim();
  if (!clean) return null;
  const [, number] = PERCENT_TEXT.exec(clean) ?? [];
  if (!number) return undefined;
  const bps = fine ? Math.round(point(number) * 1_000) / 10 : Math.round(point(number) * 100);
  return bps <= most ? bps : undefined;
}

/** A share of the price or a sum. Without a sign, 100 and less is a share: nobody puts down $20. */
export function typedAmount(text: string): Read<LoiAmount> {
  const clean = text.trim();
  if (!clean) return null;
  if (/%|percent|pct/i.test(clean) || (/^(?:\d+(?:\.\d*)?|\d+,\d{0,2}|[.,]\d+)$/.test(clean) && point(clean) <= 100)) {
    const bps = typedBps(clean);
    return bps === undefined || bps === null ? undefined : { bps };
  }
  const cents = typedCents(clean);
  return cents === undefined || cents === null ? undefined : { cents };
}

/** Days, also as weeks or months of 30 days. Null is "none", said in words; an empty text says nothing. */
export function typedDays(text: string): Read<number> {
  const clean = text.trim();
  if (NONE_TEXT.test(clean)) return null;
  const [, number, unit = "d"] = DAYS_TEXT.exec(clean) ?? [];
  return number ? Number(number) * (/^w/i.test(unit) ? 7 : /^m/i.test(unit) ? 30 : 1) : undefined;
}

/** How long a loan runs, in months. A plain number means years. */
export function typedMonths(text: string): Read<number> {
  const clean = text.trim();
  if (!clean) return null;
  const [, number, unit = "y"] = YEARS_TEXT.exec(clean) ?? [];
  const months = number ? point(number) * (/^m/i.test(unit) ? 1 : 12) : Number.NaN;
  return Number.isInteger(months) && months >= 1 && months <= 600 ? months : undefined;
}

/** How a value stands in its field before somebody types: the money field has its $ in front already. */
export function centsText(cents: number | null) {
  if (cents === null) return "";
  const whole = groupDigits(String(Math.floor(cents / 100)));
  return cents % 100 ? `${whole}.${String(cents % 100).padStart(2, "0")}` : whole;
}
export const amountText = (amount: LoiAmount | null) => (!amount ? "" : "bps" in amount ? bpsText(amount.bps) : `$${centsText(amount.cents)}`);
export const bpsText = (bps: number | null) => (bps === null ? "" : `${Number((bps / 100).toFixed(3))}%`);
export const daysText = (days: number | null) => (days === null ? "" : String(days));
export const monthsText = (months: number | null) => (months === null ? "" : months % 12 ? countOf(months, "month") : String(months / 12));

/**
 * Plain digits get their commas while they are typed. Anything else stays as it is until the field is left, and so does a
 * comma that somebody types: "6,5" must not become 65. `before` is what stood there one key earlier.
 */
export function regrouped(text: string, before = "") {
  const typesCommas = text.split(",").length > before.split(",").length || grouped(before) !== before;
  return typesCommas && text.includes(",") ? text : grouped(text);
}
function grouped(text: string) {
  const [, sign = "", whole, rest = ""] = /^(\$?)([\d,]+)(\.\d*)?$/.exec(text) ?? [];
  if (!whole) return text;
  return sign + groupDigits(whole.replace(/,/g, "").replace(/^0+(?=\d)/, "")) + rest;
}

/** Where the caret belongs in the regrouped text: behind the same characters as before, commas aside. */
export function caretIn(text: string, typedBefore: string) {
  let left = typedBefore.replace(text.includes("$") ? /[^\d.$]/g : /[^\d.]/g, "").length;
  let at = 0;
  while (left > 0 && at < text.length) {
    if (/[\d.$]/.test(text.charAt(at))) left -= 1;
    at += 1;
  }
  return at;
}

/* ------------------------------------------------ One field, key by key ------------------------------------------------ */

/** One kind of thing people type. `read` answers undefined when nobody can tell what is meant, or when it can't be that much. */
export type Kind<T> = {
  /** Digits get their commas while they are typed. */
  grouped?: boolean;
  keyboard?: "numeric";
  prefix?: string;
  read: (text: string) => Read<T>;
  unit?: string;
  write: (value: T | null) => string;
  wrong: string | ((text: string) => string);
};
const kindOf = <T>(kind: Kind<T>) => kind;
/** The unit stands behind a plain number. Whoever types "18 months" or "2 weeks" has said it already. */
export const unitBehind = (text: string, unit?: string) => (/^\s*\d[\d\s.,]*$/.test(text) ? unit : undefined);

export const MONEY = kindOf<number>({
  grouped: true, prefix: "$", write: centsText, wrong: "Enter an amount like 850,000 or 1.2M, up to $100,000,000.",
  read: (text) => {
    const cents = typedCents(text);
    return cents && cents > LOI_MAX_CENTS ? undefined : cents;
  },
});
/** A share of the price or a sum. */
const shareLike = (wrong: string) => kindOf<LoiAmount>({
  grouped: true, write: amountText, wrong,
  read: (text) => {
    const amount = typedAmount(text);
    return amount && "cents" in amount && amount.cents > LOI_MAX_CENTS ? undefined : amount;
  },
});
export const SHARE = shareLike("Enter a share like 20%, or an amount like 230,000.");
export const COMMISSION = shareLike("Enter a share like 2.5%, or an amount like 25,000.");
export const RATE = kindOf<number>({
  read: (text) => typedBps(text, { fine: true, most: LOI_MAX_RATE }), write: bpsText, wrong: (text) => (typedBps(text) ? `${bpsText(LOI_MAX_RATE)} is the most.` : "Enter a rate like 6.25%."),
});
export const YEARS = kindOf<number>({ read: typedMonths, unit: "years", write: monthsText, wrong: "Enter years like 30, or months like 18 months." });
/** From 1 day on. With `none` somebody can also have no days, but only by saying so: an emptied field is no answer. */
export const daysUpTo = (most: number, { none = false, tooMany = `${most} days is the most.` } = {}) => kindOf<number>({
  keyboard: "numeric", unit: "days", write: daysText,
  read: (text) => {
    if (!none && !text.trim()) return null;
    const days = typedDays(text);
    if (days === null) return none ? null : undefined;
    return days && days <= most ? days : undefined;
  },
  wrong: (text) => ((typedDays(text) ?? 0) > most ? tooMany : none ? "Enter the days, or choose None." : "Enter a number of days, like 30."),
});

/** A field somebody types into: what stands there, what it means to the letter, and what the letter said when they began. */
export type Typing<T> = { from: T | null; text: string; value: T | null };
/** The words of the beginning mean what they meant then, also an empty field where that is no answer. */
export const readIn = <T>({ read, write }: Kind<T>, { from, text }: Pick<Typing<T>, "from" | "text">) => (text === write(from) ? from : read(text));

/** After one more key. What nobody can read changes nothing: the letter says again what it said before. */
export function typedOn<T>(kind: Kind<T>, { from, text: before }: Typing<T>, typed: string, pasted = false): Typing<T> {
  // What stands in front of the field already is not needed in it once more.
  const bare = kind.prefix ? typed.replace(kind.prefix, "").trimStart() : typed;
  const text = kind.grouped && !pasted ? regrouped(bare, before) : bare;
  const read = readIn(kind, { from, text });
  return { from, text, value: read === undefined ? from : read };
}

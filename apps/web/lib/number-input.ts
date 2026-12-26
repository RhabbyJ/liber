const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "1.850", "1.250.000,00": how most of the world groups digits. Nobody means one foot and 850 thousandths. */
const DOTTED = /^\d{1,3}(?:\.\d{3})+(?:,\d{0,2})?$/;

/** "850k", "1.2 million": only these whole words, so "350 monthly" stays 350. */
const SHORT = /^(\d+(?:\.\d+)?)(k|thousand|m|mil|million)$/;

/** What someone typed or pasted ("$1,250,000.00", "1.2m", "850k") as plain digits; "" when there is no number. */
export function parseWholeNumber(text: string, maxDigits = 12) {
  const typed = text.trim().toLowerCase().replace(/[$\s]/g, "");
  const clean = DOTTED.test(typed) ? typed.replace(/,.*/, "").replaceAll(".", "")
    // "1,2m": a comma where others write a point.
    : typed.replace(/^(\d+),(\d{1,2})(?=[a-z]+$)/, "$1.$2").replaceAll(",", "");
  const short = SHORT.exec(clean);
  const digits = short
    ? String(Math.round(Number(short[1]) * (/^[kt]/.test(short[2]!) ? 1_000 : 1_000_000)))
    // Also "350.00/month" and "925,000.00 USD".
    : clean.replace(/\.\d*(?=\D*$)/, "").replace(/\D/g, "");
  return digits.replace(/^0+(?=\d)/, "").slice(0, maxDigits);
}

export function groupDigits(digits: string) {
  return digits === "" ? "" : grouped.format(Number(digits));
}

const GROUPED = /^\$?\s*\d{1,3}(?:,\d{3})+$/;

/**
 * Whether a box leaves `typed` alone until it is left, because it is about to become "1.2m", "850 thousand" or "1,2m".
 * `shown` and `digits` are what stood in it before: a comma that the box itself has set does not count.
 */
export function staysAsTyped(typed: string, shown: string, digits: string) {
  if (/[.kmt]/i.test(typed)) return true;
  if (!typed.includes(",") || GROUPED.test(typed)) return false;
  return typed.split(",").length > shown.split(",").length || shown !== groupDigits(digits);
}

/** Where the caret belongs after commas moved: behind the same number of digits as before. */
export function caretAfterDigits(text: string, digitCount: number) {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (/\d/.test(text[index]!)) seen += 1;
    if (seen === digitCount) return index + 1;
  }
  return text.length;
}

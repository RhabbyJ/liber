import { z } from "zod";

/** "$1,250,000", "1 250 000", "2.5": digits with the usual grouping. Anything unclear ("2,5") is refused, never guessed. */
const NUMBER = /^(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+|\d+)(?:\.\d+)?$/;

/** Text from a form as a number: blank is undefined, nonsense is NaN, which no schema accepts. */
export function parseNumberInput(value: unknown) {
  if (value === null) return undefined;
  if (typeof value !== "string") return value;
  const text = value.trim().replace(/^\$\s*/, "").replace(/\s+/g, " ");
  if (text === "") return undefined;
  return NUMBER.test(text) ? Number(text.replace(/[, ]/g, "")) : Number.NaN;
}

/** An optional number a person types. `like` is an example for the message: "Enter a whole number, like 3." */
export function optionalNumber({ like, max, min = 0, step = 1 }: { like: string; max: number; min?: number; step?: number }) {
  const wrong = `Enter ${step === 1 ? "a whole number" : "a number"}, like ${like}.`;
  return z.preprocess(parseNumberInput, z.number({ error: wrong })
    .min(min, min ? `Enter ${min.toLocaleString("en-US", { useGrouping: min >= 10_000 })} or more.` : wrong)
    .max(max, `Enter ${max.toLocaleString("en-US", { useGrouping: max >= 10_000 })} or less.`)
    .refine((value) => Number.isInteger(value / step), step === 0.5 ? "Use whole or half baths, like 2.5." : wrong)
    .optional());
}

/** An optional amount in whole dollars, also as people shorten it: "850k", "$1.2M". Cents are dropped: nobody means them here. */
export function optionalMoney({ like = "925,000", max = 100_000_000 } = {}) {
  const wrong = `Enter an amount in dollars, like ${like}.`;
  return z.preprocess((value) => {
    const [, amount, unit] = /^\$?\s*(\d+(?:\.\d+)?)\s*([km])$/i.exec(typeof value === "string" ? value.trim() : "") ?? [];
    const number = amount ? Number(amount) * (unit!.toLowerCase() === "k" ? 1_000 : 1_000_000) : parseNumberInput(value);
    return typeof number === "number" && Number.isFinite(number) ? Math.round(number) : number;
  }, z.number({ error: wrong }).min(0, wrong).max(max, `Enter $${max.toLocaleString("en-US")} or less.`).optional());
}

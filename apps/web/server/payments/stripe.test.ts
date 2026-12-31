import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { priceInCents } from "../identity/price";
import { hasStripe, isFromStripe, readCheckout } from "./stripe";

const SECRET = "placeholder-secret";
const NOW = 1_798_000_000_000;
const signed = (text: string, { at = NOW / 1_000, secret = SECRET } = {}) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${text}`).digest("hex")}`;

beforeEach(() => { vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET); vi.stubEnv("STRIPE_SECRET_KEY", "placeholder"); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("believes only what Stripe signed, over exactly these words and just now", () => {
  expect(isFromStripe("{}", signed("{}"), NOW)).toBe(true);
  // While a secret is replaced there are two signatures.
  expect(isFromStripe("{}", `${signed("{}", { secret: "old" })},v1=${signed("{}").split("v1=")[1]}`, NOW)).toBe(true);
  for (const header of [null, "", "t=1", "v1=abc", signed("{} "), signed("{}", { secret: "other" }), signed("{}", { at: NOW / 1_000 - 301 }), signed("{}").replace("v1", "v0")]) expect(isFromStripe("{}", header, NOW), String(header)).toBe(false);
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  expect(isFromStripe("{}", signed("{}", { secret: "" }), NOW)).toBe(false);
  expect(hasStripe()).toBe(false);
});

it("sends the key nowhere but to Stripe or this computer", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (address: string) => { asked.push(new URL(address).origin); return Response.json({ id: "cs" }); });
  for (const origin of ["", "https://stripe.example", "http://127.0.0.1.example:80", "http://127.0.0.1:12111"]) { vi.stubEnv("STRIPE_LOCAL_ORIGIN", origin); await readCheckout("cs"); }
  expect(asked).toEqual(["https://api.stripe.com", "https://api.stripe.com", "https://api.stripe.com", "http://127.0.0.1:12111"]);
});

it("takes the price in dollars, and $19 for anything it can't read", () => {
  expect(["29", "9.50", "", undefined, "free", "0", "-5", "19.5"].map((text) => priceInCents(text))).toEqual([2_900, 950, 1_900, 1_900, 1_900, 1_900, 1_900, 1_900]);
});

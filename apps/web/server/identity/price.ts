import { exactMoney } from "../../lib/format";
import { findPrices, hasStripe, makePrice } from "../payments/stripe";

const USUAL = 1_900;

/** What a check costs, in cents: LIBER_ID_CHECK_PRICE in dollars, or $19. */
export function priceInCents(text = process.env.LIBER_ID_CHECK_PRICE) {
  const cents = /^\d{1,3}(\.\d{2})?$/.test(text?.trim() ?? "") ? Math.round(Number(text) * 100) : 0;
  // Stripe takes no payment under 50 cents.
  return cents >= 50 ? cents : USUAL;
}

/** At Stripe, like the prices of the plans: there a code for a discount can be kept to this one thing. */
export async function priceAtStripe() {
  const amount = priceInCents();
  const key = `liberdoor_id_check_${amount}`;
  const [found] = await findPrices([key]);
  return found ?? await makePrice({
    currency: "usd", lookup_key: key, "product_data[name]": "LiberDoor ID check", transfer_lookup_key: "true", unit_amount: String(amount),
  }, `price:${key}`);
}

/** "$19", or null while nobody is asked for a check. */
export const checkPrice = () => (hasStripe() ? exactMoney(priceInCents() / 100) : null);

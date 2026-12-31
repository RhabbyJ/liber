import { exactMoney } from "../../lib/format";
import { hasStripe } from "../payments/stripe";

const USUAL = 1_900;

/** What a check costs, in cents: LIBER_ID_CHECK_PRICE in dollars, or $19. */
export function priceInCents(text = process.env.LIBER_ID_CHECK_PRICE) {
  const cents = /^\d{1,3}(\.\d{2})?$/.test(text?.trim() ?? "") ? Math.round(Number(text) * 100) : 0;
  // Stripe takes no payment under 50 cents.
  return cents >= 50 ? cents : USUAL;
}

/** "$19", or null while nobody is asked for a check. */
export const checkPrice = () => (hasStripe() ? exactMoney(priceInCents() / 100) : null);

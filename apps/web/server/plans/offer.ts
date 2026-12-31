import { createHash } from "node:crypto";
import { PAID_PLANS, PLANS, type PaidPlan } from "@liber/validators";
import { PLANS_PAGE } from "../../lib/plans-link";
import { findPortals, findPrices, makePortal, makePrice, openPortal, type Price } from "../payments/stripe";

// Our prices and the page where people manage their plan, as Stripe has to know them. Both are made there the first time they
// are needed, so a new account at Stripe or a new number in PLANS needs nobody's hand.

/** The amount is part of the name: another price is another thing at Stripe, and whoever has the old one keeps it. */
const keyOf = (plan: PaidPlan) => `liberdoor_${plan.toLowerCase()}_${PLANS[plan].price * 100}_month`;

/** Which plan a price at Stripe stands for, also one that is no longer sold. */
export const planOfPrice = (price: Price | undefined) => PAID_PLANS.find((plan) => plan === price?.metadata.plan);

export async function planPrices(): Promise<Record<PaidPlan, Price>> {
  const found = await findPrices(PAID_PLANS.map(keyOf));
  const [plus, pro] = await Promise.all(PAID_PLANS.map(async (plan) => found.find(({ lookup_key }) => lookup_key === keyOf(plan)) ?? await makePrice({
    currency: "usd", lookup_key: keyOf(plan), "metadata[plan]": plan, "product_data[name]": `LiberDoor ${PLANS[plan].name}`, "recurring[interval]": "month",
    transfer_lookup_key: "true", // from one that somebody has put away at Stripe
    unit_amount: String(PLANS[plan].price * 100),
  }, `price:${keyOf(plan)}`)));
  return { PLUS: plus!, PRO: pro! };
}

/**
 * Stripe's page for the card, the bills, another plan and cancelling. With `to` it asks at once whether to change to that
 * plan, and says what that costs today.
 */
export async function managePage({ back, customerId, site, to }: { back: string; customerId: string; site: string; to?: { itemId: string; plan: PaidPlan; subscriptionId: string } }) {
  const prices = await planPrices();
  const fields = {
    "business_profile[privacy_policy_url]": `${site}/privacy`,
    "business_profile[terms_of_service_url]": `${site}/terms`,
    default_return_url: `${site}${PLANS_PAGE}`,
    "features[invoice_history][enabled]": "true",
    "features[payment_method_update][enabled]": "true",
    "features[subscription_cancel][enabled]": "true",
    "features[subscription_cancel][mode]": "at_period_end",
    "features[subscription_update][default_allowed_updates][0]": "price",
    "features[subscription_update][enabled]": "true",
    // What is left of the month counts at once, in both directions.
    "features[subscription_update][proration_behavior]": "always_invoice",
    ...Object.fromEntries(PAID_PLANS.flatMap((plan, at) => [
      [`features[subscription_update][products][${at}][prices][0]`, prices[plan].id], [`features[subscription_update][products][${at}][product]`, prices[plan].product],
    ])),
  };
  // Another page as soon as anything about it is different.
  const version = createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 32);
  const { id: configuration } = (await findPortals()).find(({ metadata }) => metadata?.liberdoor === version) ?? await makePortal({ ...fields, "metadata[liberdoor]": version }, `portal:${version}`);
  const { url } = await openPortal({
    configuration, customer: customerId, return_url: back,
    ...(to ? {
      "flow_data[after_completion][redirect][return_url]": back,
      "flow_data[after_completion][type]": "redirect",
      "flow_data[subscription_update_confirm][items][0][id]": to.itemId,
      "flow_data[subscription_update_confirm][items][0][price]": prices[to.plan].id,
      "flow_data[subscription_update_confirm][items][0][quantity]": "1",
      "flow_data[subscription_update_confirm][subscription]": to.subscriptionId,
      "flow_data[type]": "subscription_update_confirm",
    } : {}),
  });
  return url;
}

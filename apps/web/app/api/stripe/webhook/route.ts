import { errorResponse, privateJson } from "../../../../server/core/route";
import { heardFromStripe } from "../../../../server/identity/check";
import { isFromStripe, type StripeEvent } from "../../../../server/payments/stripe";
import { heardOfPass } from "../../../../server/plans/passes";
import { readBoundedText } from "../../../../server/request-body";

/** Stripe calls this when somebody has paid or an ID was checked. After anything but 200 it calls again, for three days. */
export async function POST(request: Request) {
  try {
    const text = await readBoundedText(request, 256 * 1024);
    if (!isFromStripe(text, request.headers.get("stripe-signature"))) return privateJson({ code: "FORBIDDEN", error: "Only Stripe may do this." }, 401);
    const event = JSON.parse(text) as StripeEvent;
    await heardFromStripe(event);
    await heardOfPass(event);
    return privateJson({ ok: true });
  } catch (error) {
    return errorResponse("POST /api/stripe/webhook", error);
  }
}

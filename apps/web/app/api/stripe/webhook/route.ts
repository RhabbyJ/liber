import { errorResponse, privateJson } from "../../../../server/core/route";
import { heardFromStripe } from "../../../../server/identity/check";
import { isFromStripe } from "../../../../server/identity/stripe";
import { readBoundedText } from "../../../../server/request-body";

/** Stripe calls this when somebody has paid or an ID was checked. After anything but 200 it calls again, for three days. */
export async function POST(request: Request) {
  try {
    const text = await readBoundedText(request, 256 * 1024);
    if (!isFromStripe(text, request.headers.get("stripe-signature"))) return privateJson({ code: "FORBIDDEN", error: "Only Stripe may do this." }, 401);
    await heardFromStripe(JSON.parse(text) as Parameters<typeof heardFromStripe>[0]);
    return privateJson({ ok: true });
  } catch (error) {
    return errorResponse("POST /api/stripe/webhook", error);
  }
}

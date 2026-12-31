import { prisma } from "@liber/db";
import { problemText } from "../../components/identity/words";
import { date, exactMoney } from "../../lib/format";
import { hasStripe, isLive } from "../payments/stripe";

export type IdCheck = {
  /** Somebody or Stripe has seen an ID that fits the account. */
  isDone: boolean;
  /** What somebody at the desk needs to help: why it did not work, or which name the ID says. */
  more: string | null;
  /** Where the payment is, and can be given back. */
  payment: { href: string; text: string } | null;
  text: string;
};

/** Where somebody stands with the ID check. The ID itself stays with Stripe, and nothing here says its number or a birthday. Null while nobody is asked for one. */
export async function idCheckOf(userId: string): Promise<IdCheck | null> {
  if (!hasStripe()) return null;
  const [check, reviewed] = await Promise.all([
    prisma.identityCheck.findFirst({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { amountCents: true, expiresAt: true, isLive: true, nameOnId: true, paidAt: true, paymentIntentId: true, problem: true, status: true },
      where: { isLive: isLive(), status: { not: "UNPAID" }, userId },
    }),
    prisma.buyerBadge.count({ where: { badgeType: "VERIFIED_IDENTITY", buyerProfile: { userId }, isTest: false, status: "ACTIVE" } }),
  ]);
  if (!check) return { isDone: reviewed > 0, more: null, payment: null, text: reviewed ? "Photo ID approved" : "Not begun" };
  const { amountCents, expiresAt, nameOnId, paidAt, paymentIntentId, problem, status } = check;
  const words = (): [string, string?] => {
    switch (status) {
      case "FAILED": return ["Didn't work", `They read: ${problemText(problem)}`];
      case "OTHER_NAME": return ["Another name", `The ID says ${nameOnId}.`];
      case "PROCESSING": return ["Being checked"];
      case "REFUNDED": return ["Refunded"];
      case "VERIFIED": return [`${expiresAt! > new Date() ? "Verified until" : "Ran out"} ${date(expiresAt!)}`];
      default: return ["Not done yet"];
    }
  };
  const [text, more = null] = words();
  return {
    isDone: reviewed > 0 || status === "VERIFIED", more, text,
    payment: paymentIntentId && paidAt ? { href: `https://dashboard.stripe.com/${check.isLive ? "" : "test/"}payments/${paymentIntentId}`, text: `${exactMoney(amountCents / 100)} on ${date(paidAt)}` } : null,
  };
}

"use server";

import { prisma } from "@liber/db";
import { buyerReportInput } from "@liber/validators";
import { profileWords } from "../../lib/admin-profile";
import { tellOfReport } from "../admin/reports";
import { isApprovedSeller } from "../authz";
import { action } from "../core/action";
import { inTransaction } from "../core/db";
import { notFound } from "../core/errors";
import { blockPerson } from "../deals/deals";
import { REPORT } from "../messaging/limits";
import { buyersOpenTo } from "./access";
import { buyerFacts, buyerSelect } from "./facts";

/**
 * A seller tells the admins about a buyer's page. What it says now is kept with the report, because the buyer can change
 * it before anybody has looked. Fields: buyerProfileId, category, details, and block to block the buyer as well.
 */
export const reportBuyer = action({ input: buyerReportInput, limit: REPORT, name: "buyer.report", role: "SELLER" }, async ({ input, user }) => {
  const { block, buyerProfileId, category, details } = input;
  const answer = { data: { blocked: block }, message: block ? "Reported and blocked. We'll look at it." : "Reported. We'll look at it." };
  if (!isApprovedSeller(user)) throw notFound();
  if (!(await buyersOpenTo(user, [buyerProfileId])).has(buyerProfileId)) {
    // The same form again, because our answer got lost on its way: the block has closed the page.
    if (block && await isDone(user.id, buyerProfileId)) return answer;
    throw notFound();
  }
  await inTransaction(async (tx) => {
    const { userId, ...profile } = await tx.buyerProfile.findUniqueOrThrow({ select: { ...buyerSelect, userId: true }, where: { id: buyerProfileId } });
    // Once is enough: while the first one waits, a second one adds nothing.
    const [report] = await tx.messageReport.createManyAndReturn({
      data: { buyerProfileId, category, details, evidenceContext: profileWords(buyerFacts(profile)), reportedUserId: userId, reporterUserId: user.id },
      select: { id: true }, skipDuplicates: true,
    });
    if (report) await tellOfReport(tx, report.id);
    if (block) await blockPerson(tx, { blockedId: userId, blockerId: user.id });
  });
  return answer;
});

/** Whether this seller's report about the page waits, and the buyer is blocked. */
async function isDone(sellerId: string, buyerProfileId: string) {
  const report = await prisma.messageReport.findFirst({ select: { reportedUserId: true }, where: { buyerProfileId, reporterUserId: sellerId, status: { in: ["OPEN", "IN_REVIEW"] } } });
  return Boolean(report && await prisma.userBlock.findFirst({ select: { blockedUserId: true }, where: { blockedUserId: report.reportedUserId, blockerUserId: sellerId } }));
}

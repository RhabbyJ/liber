import { prisma } from "@liber/db";
import { countOf, dayKey, listOf, TIME_ZONE } from "../../lib/format";
import { waitingCounts } from "../admin/waiting";
import { testingMode } from "../testing-mode";
import { queueMail } from "./notify";

/** Los Angeles hours. After noon it can wait until tomorrow. */
const [FROM, UNTIL] = [8, 12];
const hourOf = (at: Date) => Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: TIME_ZONE }).format(at));

/** One mail each morning to every admin with what waits for their decision, if anything does. In testing mode everybody is an admin, so nobody is told. */
export async function tellAdmins(now = new Date(), testing = testingMode()) {
  if (testing || hourOf(now) < FROM || hourOf(now) >= UNTIL) return 0;
  const day = dayKey(now);
  const admins = await prisma.user.findMany({ select: { id: true }, where: { roles: { has: "ADMIN" }, status: "ACTIVE" } });
  let told = 0;
  for (const { id: userId } of admins) {
    const { all, documents, homes, profiles, reports, sellers } = await waitingCounts(userId);
    if (!all) continue;
    const each = { report: reports, seller: sellers, home: homes, document: documents, profile: profiles };
    const list = listOf(Object.entries(each).filter(([, count]) => count).map(([what, count]) => countOf(count, what)));
    if (await queueMail(prisma, { data: { list }, eventKey: `ADMIN_DAILY:${day}`, href: "/admin", kind: "ADMIN_DAILY", subjectId: day, userId })) told += 1;
  }
  return told;
}

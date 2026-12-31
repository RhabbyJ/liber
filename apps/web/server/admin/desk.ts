import { prisma } from "@liber/db";
import { saysOurMistake, type CaseList } from "@liber/validators";
import { keptText } from "../../lib/admin-profile";
import type { HomeFacts } from "../../lib/home-facts";
import { countOf } from "../../lib/format";
import { homeFacts, homeSelect } from "../homes/facts";
import { personSelect } from "../people";
import { documentRule } from "../verification/badges";
import { accountPerson, type AccountPerson } from "./names";
import { reportLabel } from "./reports";
import { caseHref, waitingCases, type CaseKind } from "./waiting";

/** The next ones move up as soon as these are decided. */
export const DESK_ROWS = 20;

type Words = {
  /** Why it is here again, or what it is about in somebody's own words. */
  detail?: string | null;
  home?: HomeFacts;
  title: string;
  what: string;
};
/** One decision that waits, as the desk shows it. */
export type DeskCase = Words & { href: string; id: string; kind: CaseKind; person: AccountPerson; since: string; urgent: boolean };

export async function deskCases(list: CaseList, adminId: string): Promise<DeskCase[]> {
  const cases = await waitingCases(list, adminId, DESK_ROWS);
  const ids = (kind: CaseKind) => ({ id: { in: cases.filter((one) => one.kind === kind).map(({ id }) => id) } });
  const [people, homes, papers, profiles, reports] = await Promise.all([
    prisma.user.findMany({
      select: { ...personSelect, _count: { select: { sellerProperties: { where: { archivedAt: null } } } }, sellerAccess: { select: { reason: true } } },
      where: { id: { in: cases.map(({ person }) => person) } },
    }),
    prisma.sellerProperty.findMany({ select: homeSelect, where: ids("HOME") }),
    prisma.verificationDocument.findMany({ select: { documentType: true, id: true }, where: ids("DOCUMENT") }),
    prisma.buyerProfile.findMany({ select: { hiddenReason: true, id: true }, where: ids("PROFILE") }),
    prisma.messageReport.findMany({
      select: { buyerProfileId: true, category: true, evidenceBodySnapshot: true, evidenceContext: true, id: true, reporter: { select: personSelect } }, where: ids("REPORT"),
    }),
  ]);
  const find = <T extends { id: string }>(rows: T[], id: string) => rows.find((row) => row.id === id);

  const wordsFor: Record<CaseKind, (id: string, person: AccountPerson) => Words | undefined> = {
    DOCUMENT: (id, { name }) => {
      const paper = find(papers, id);
      return paper && { title: name, what: documentRule(paper.documentType)?.label ?? "Document" };
    },
    HOME: (id, { name }) => {
      const row = find(homes, id);
      const home = row && homeFacts(row);
      return home && { home, title: [home.name, home.city].filter(Boolean).join(", "), what: `Ownership papers from ${name}` };
    },
    PROFILE: (id, { name }) => {
      const profile = find(profiles, id);
      return profile && { detail: profile.hiddenReason && `Hidden before: ${profile.hiddenReason}`, title: name, what: "Changed a hidden profile" };
    },
    REPORT: (id, { name }) => {
      const report = find(reports, id);
      const words = report && (report.buyerProfileId ? keptText(report.evidenceContext) : report.evidenceBodySnapshot);
      return report && {
        detail: words && `"${words}"`, title: reportLabel(report), what: `${accountPerson(report.reporter).name} about ${name}${report.buyerProfileId ? "'s buyer page" : ""}`,
      };
    },
    SELLER: (id, { name }) => {
      const account = find(people, id);
      const [reason, homesAdded] = [account?.sellerAccess?.reason, account?._count.sellerProperties];
      const detail = saysOurMistake(reason) ? "Approved by mistake, and on hold until somebody decides" : reason ? `Asked again. Last time: ${reason}` : homesAdded ? `${countOf(homesAdded, "home")} added` : "No home yet";
      return { detail, title: name, what: "Wants to sell" };
    },
  };
  return cases.flatMap(({ id, kind, person: personId, since, urgent }) => {
    const account = find(people, personId);
    const person = account && accountPerson(account);
    const words = person && wordsFor[kind](id, person);
    // Nothing when it was decided between the two reads.
    return words ? [{ ...words, href: `${caseHref({ id, kind, person: personId })}?show=${list}`, id, kind, person, since: since.toISOString(), urgent }] : [];
  });
}

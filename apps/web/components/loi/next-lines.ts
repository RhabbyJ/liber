import type { LoiRole, LoiTerms } from "@liber/validators/src/loi-terms";
import { countOf, date, exactMoney, listOf } from "../../lib/format";
import { amountAt } from "./fields";

const DAY = 86_400_000;

/**
 * What usually happens between terms both agreed on and the keys, for one of the two, with the numbers of their own letter.
 * Nothing of it happens on LiberDoor. `name` is the other person's first name. Once there is a contract (`contractAt`) only
 * the rest of it stands here, with days instead of numbers of days.
 */
export function nextLines(terms: LoiTerms, { contractAt, name, role }: { contractAt: string | null; name: string; role: LoiRole }): string[] {
  const { appraisalDays, closingDays, deposit, disclosureDays, escrowCompany, financing, inspectionDays, lender, loanDays, possession, price } = terms;
  const buying = role === "BUYER";
  const until = (days: number) => (contractAt ? `until ${date(new Date(Date.parse(contractAt) + days * DAY))}` : countOf(days, "day"));
  const sum = price ? ` of ${exactMoney(amountAt(deposit, price) / 100)}` : "";
  const escrow = escrowCompany?.company || "an escrow company";

  const checks = ([["to inspect the home", inspectionDays], ["for the appraisal", appraisalDays], ["to get the loan approved", loanDays]] as const)
    .flatMap(([what, days]) => (days ? [`${until(days)} ${what}`] : []));
  const has = checks.length ? `${buying ? "You have" : `${name} has`} ${listOf(checks)}.` : null;
  const reads = disclosureDays ? ` ${buying ? "You have" : `${name} has`} ${until(disclosureDays)} to read them.` : "";
  const closes = closingDays ? (contractAt ? `Around ${date(new Date(Date.parse(contractAt) + closingDays * DAY))}` : `About ${countOf(closingDays, "day")} after the contract`) : "At the closing";
  const keys = possession.type === "CLOSING" ? (buying ? "you get the keys" : "you hand over the keys") : null;

  return [
    ...(contractAt ? [] : [
      `You and ${name} choose who prepares the purchase agreement, often a real estate attorney or an agent, and give them this LOI.`,
      "You both read the agreement and decide. Only that agreement binds you.",
    ]),
    `${buying ? "You pay" : `${name} pays`} the deposit${sum} to ${escrow}, usually within three business days of the contract.`,
    buying ? `${name} gives you the disclosures California asks for.${reads}` : `You give ${name} the disclosures California asks for.${reads}`,
    ...(financing.type === "LOAN" && buying ? [`You give ${lender?.company || "your lender"} the contract, so that the loan can go ahead.`] : []),
    ...(has ? [has] : []),
    `${closes} the money is paid out, the deed is recorded${keys ? `, and ${keys}` : ""}.`,
  ];
}

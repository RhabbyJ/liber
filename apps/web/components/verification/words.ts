import { BUYER_DOCUMENTS, type Badge, type BuyerDocument } from "@liber/validators";
import { date, money } from "../../lib/format";
import type { Standing } from "../../server/buyer/verification";

type Words = {
  /** What counts, in one line. */
  accepts: string;
  add: string;
  again: string;
  /** Where the row is on /buyer/badges. */
  anchor: string;
  /** What it is sent as. */
  kind: BuyerDocument;
  /** What is over once the document is taken back. */
  loses: string;
  sentence: string;
  title: string;
  yours: string;
};

const OWN: Record<Badge, Omit<Words, "kind" | "sentence" | "title">> = {
  PRE_APPROVED: {
    accepts: "From your lender, with your name, the amount and a current date. Black out your Social Security number.",
    add: "Add your letter", again: "Add a new letter", anchor: "pre-approval",
    loses: "Your badge ends at once, and you can't submit a letter of intent with a loan until you add another letter.", yours: "Your letter",
  },
  VERIFIED_FUNDS: {
    accepts: "A current statement from your bank or investment account, with your name and the amount. Black out account numbers.",
    add: "Add your statement", again: "Add a new statement", anchor: "funds", loses: "Your badge ends at once.", yours: "Your statement",
  },
  VERIFIED_IDENTITY: {
    accepts: "Your driver's license, state ID or passport, as long as it is valid.",
    add: "Add your photo ID", again: "Add a new photo ID", anchor: "photo-id", loses: "Your badge ends at once.", yours: "Your photo ID",
  },
};

export function wordsOf(badge: Badge): Words {
  const { label: title, sentence, value: kind } = BUYER_DOCUMENTS.find((one) => one.badge === badge)!;
  return { ...OWN[badge], kind, sentence, title };
}

const GET_VERIFIED = "Get verified";
const SHOW_MONEY = "Show how you'll pay";
/** Nothing has happened: a document would help, and that is all there is to say. */
export const asksForPaper = ({ title }: { title: string }) => title === GET_VERIFIED || title === SHOW_MONEY;

/** The one thing worth saying about the badges on the profile page, and where it leads. The most urgent first. */
export function verificationNews(standings: Standing[]) {
  const news = (standing: Standing, title: string, text: string) => ({ href: `/buyer/badges#${wordsOf(standing.type).anchor}`, text, title });
  const verified = standings.filter((standing) => standing.state === "VERIFIED" && !standing.isTest && !standing.wants);

  const refusal = (standing: Standing) => news(standing, `Your ${wordsOf(standing.type).sentence} wasn't approved`, "See why, and add another one.");
  const refused = standings.find(({ state }) => state === "REJECTED");
  if (refused) return refusal(refused);

  const short = standings.find((standing) => standing.state === "VERIFIED" && standing.wants && standing.next?.state !== "REVIEW");
  if (short?.state === "VERIFIED") return news(short, `Your ${wordsOf(short.type).sentence} covers homes up to ${money(short.covers!)}`, "Your budget is higher, so sellers don't see that badge.");

  const ending = standings.find((standing) => standing.state === "VERIFIED" && standing.soon && !standing.next);
  if (ending?.state === "VERIFIED") return news(ending, `Your ${wordsOf(ending.type).sentence} counts until ${date(ending.until!)}`, "Add a new one to keep your badge.");

  // The badge it was meant to renew still counts.
  const renewal = standings.find((standing) => standing.state === "VERIFIED" && standing.next?.state === "REJECTED");
  if (renewal) return refusal(renewal);

  const waiting = standings.find((standing) => standing.state === "REVIEW" || (standing.state === "VERIFIED" && standing.next));
  if (waiting) return news(waiting, `Your ${wordsOf(waiting.type).sentence} is in review`, "We'll let you know when it's done.");

  // How somebody pays is worth a word beside another badge too: without a letter there is no letter of intent with a loan.
  const ended = standings.find(({ state, type }) => state === "ENDED" && !(verified.length && type === "VERIFIED_IDENTITY"));
  if (ended) return news(ended, `Your ${wordsOf(ended.type).sentence} no longer counts`, "Add a new one to get your badge back.");

  if (verified.some(({ type }) => type !== "VERIFIED_IDENTITY")) return { href: "/buyer/badges", text: "Your badges and documents", title: "Verification" };
  // With an ID check nobody is online without that badge, so it says nothing about the money.
  if (verified.length) return { href: "/buyer/badges", text: "Sellers prefer buyers with a pre-approval or proof of funds.", title: SHOW_MONEY };
  return { href: "/buyer/badges", text: "Sellers prefer verified buyers. One document is enough.", title: GET_VERIFIED };
}

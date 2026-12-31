import { BADGES, labelOf } from "@liber/validators";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { dealWords } from "../../lib/deal-text";
import { phraseOf } from "../../lib/format";
import { wishList } from "../../lib/home-text";
import { markOf, missText, type MatchKey, type MatchLine } from "../../lib/match";
import type { CompareCell, CompareRow } from "./compare-table";

export type ComparedBuyer = Pick<BuyerCardFacts, "badges" | "downPayment" | "financing" | "invited" | "match" | "note" | "timeline" | "wishes">;

type Row = {
  key: string;
  label: string;
  /** The same wish in the comparison with a home. */
  match?: MatchKey;
  /** What it means when a buyer left it open. */
  open: string;
};

/** In the order a seller asks: how much, how soon, how sure, and then where and what. */
const ROWS: Row[] = [
  { key: "budget", label: "Budget", match: "budget", open: "Not stated" },
  { key: "timeline", label: "Buying", open: "Not stated" },
  { key: "financing", label: "Paying with", open: "Not stated" },
  { key: "down", label: "Down payment", open: "Not stated" },
  { key: "badges", label: "Checked by LiberDoor", open: "Nothing yet" },
  { key: "areas", label: "Places", match: "area", open: "Not stated" },
  { key: "type", label: "Home type", match: "type", open: "Any" },
  { key: "beds", label: "Bedrooms", match: "beds", open: "Any" },
  { key: "baths", label: "Bathrooms", match: "baths", open: "Any" },
  { key: "size", label: "Size", match: "size", open: "Any" },
  { key: "lot", label: "Lot", match: "lot", open: "Any" },
  { key: "year", label: "Year built", match: "year", open: "Any" },
  { key: "condition", label: "Condition", match: "condition", open: "Any" },
  { key: "must", label: "Must have", match: "must", open: "Nothing" },
  { key: "nice", label: "Nice to have", match: "nice", open: "Nothing" },
  { key: "note", label: "Your note", open: "" },
];

/** What the home has here is the same for every buyer, so it stands beside the label. "No pool" depends on who asks for one. */
const SAME_FOR_ALL: MatchKey[] = ["baths", "beds", "budget", "condition", "lot", "size", "type", "year"];

/** Buyers side by side, one row for each thing at least one of them said. `home`: the seller's home they are compared with. */
export function compareRows(buyers: ComparedBuyer[], home?: { city: string | null; id: string }): CompareRow[] {
  const said = buyers.map((buyer) => {
    const facts = new Map(wishList(buyer).map(({ key, value }) => [key, value]));
    // "Any home type" is what wishList says when somebody left it open.
    if (!buyer.wishes.homeTypes.length) facts.delete("type");
    facts.set("badges", phraseOf(buyer.badges.map(({ isTest, type }) => `${labelOf(BADGES, type)}${isTest ? " (test)" : ""}`)));
    facts.set("note", buyer.note ?? "");
    return facts;
  });
  const rows = ROWS.flatMap(({ key, label, match, open }) => {
    if (!said.some((facts) => facts.get(key))) return [];
    const lines = buyers.map((buyer) => (match && buyer.match?.find((line) => line.key === match)) || null);
    const compared = lines.find(Boolean);
    const measure = !compared ? null : compared.key === "area" ? home?.city : SAME_FOR_ALL.includes(compared.key) ? compared.home || NOT_STATED : null;
    return [row(key, label, lines.map((line, index) => ({ ...verdict(line), text: said[index]!.get(key) || open })), measure)];
  });
  const deals = buyers.map(({ invited }) => home && invited.find(({ homeId }) => homeId === home.id));
  return [
    ...(deals.some(Boolean) ? [row("invite", "Your invite", deals.map((deal) => ({ text: deal ? dealWords(deal.state, "SELLER").label : "No open invite" })))] : []),
    ...rows,
  ];
}

const row = (key: string, label: string, cells: CompareCell[], measure?: string | null): CompareRow =>
  ({ cells, differs: new Set(cells.map(({ text }) => text)).size > 1, key, label, ...(measure ? { measure } : {}) });

const NOT_STATED = "Not stated";

/** How the home does on one wish. */
function verdict(line: MatchLine | null): Omit<CompareCell, "text"> {
  if (!line) return {};
  const { home, key, result } = line;
  const more = result === "extra" || (key === "must" && result !== "fits") ? home || NOT_STATED : key === "budget" ? missText(line) : null;
  return { mark: markOf(line) ?? undefined, more: more ?? undefined };
}

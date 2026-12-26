import { describes } from "@liber/validators";
import { dealWords, type DealState } from "../../lib/deal-text";
import { endTime } from "../../lib/format";
import { featureNames, homeFactList, placeText, priceText } from "../../lib/home-text";
import { markOf, missText, type MatchKey } from "../../lib/match";
import type { ComparedInvite } from "../../server/invites/compare";
import type { CompareCell, CompareRow } from "../saved/compare-table";

type Row = {
  key: string;
  label: string;
  /** The wish it is compared with. */
  match?: MatchKey;
  /** What only some types of home have, see describes(). */
  of?: "lot" | "rooms";
};

/** In the order a buyer asks: what it costs and where it is, and then what it has. */
const ROWS: Row[] = [
  { key: "price", label: "Price", match: "budget" },
  { key: "perFoot", label: "Price per sqft", of: "rooms" },
  { key: "place", label: "Place", match: "area" },
  { key: "type", label: "Home type", match: "type" },
  { key: "beds", label: "Bedrooms", match: "beds", of: "rooms" },
  { key: "baths", label: "Bathrooms", match: "baths", of: "rooms" },
  { key: "size", label: "Size", match: "size", of: "rooms" },
  { key: "lot", label: "Lot", match: "lot", of: "lot" },
  { key: "year", label: "Year built", match: "year", of: "rooms" },
  { key: "condition", label: "Condition", match: "condition", of: "rooms" },
  { key: "stories", label: "Stories", of: "rooms" },
  { key: "parking", label: "Parking", of: "rooms" },
  { key: "hoa", label: "HOA" },
  { key: "must", label: "Must have", match: "must", of: "rooms" },
  { key: "nice", label: "Nice to have", match: "nice", of: "rooms" },
  { key: "features", label: "Features", of: "rooms" },
];

const NOT_STATED = "Not stated";
const NOTHING_TO_SAY = "Doesn't apply";

/** Invited homes side by side: how long there is to reply, and one row for each thing that a home states or the buyer asked for. */
export function homeRows(invites: ComparedInvite[]): CompareRow[] {
  const facts = invites.map(({ fit, home }) => new Map([
    ...homeFactList(home).map(({ key, value }) => [key, value] as const),
    ["features", featureNames(home.features).join(", ")], ["place", placeText(home)], ["price", home.price ? priceText(home) : ""],
    ...fit.flatMap(({ home: has, key }) => (key === "must" || key === "nice" ? [[key, has] as const] : [])),
  ]));
  const rows = ROWS.flatMap(({ key, label, match, of }) => {
    const lines = invites.map(({ fit }) => (match && fit.find((line) => line.key === match)) || null);
    const cells = invites.map(({ home }, index): CompareCell => {
      if (of && !describes(home.type)[of]) return { text: NOTHING_TO_SAY };
      const [line, text] = [lines[index], facts[index]!.get(key)];
      const [mark, off] = line ? [markOf(line), line.key === "budget" ? missText(line, "BUYER") : null] : [];
      // The sign says nothing more than "Not stated" does.
      return { ...(mark ? { mark: text ? mark : { ...mark, words: "" } } : {}), ...(off ? { more: off } : {}), text: text || NOT_STATED };
    });
    const wish = lines.find(Boolean)?.wish;
    // The buyer knows where they look, and that can be a long list.
    return wish || cells.some(({ text }) => text !== NOT_STATED && text !== NOTHING_TO_SAY) ? [row(key, label, cells, key === "place" ? undefined : wish)] : [];
  });
  const notes = invites.some(({ note }) => note) ? [row("note", "Your note", invites.map(({ note }) => ({ text: note })))] : [];
  return [row("invite", "Invite", invites.map(({ person, state }) => ({ more: `From ${person.name}`, text: stateText(state) }))), ...rows, ...notes];
}

const row = (key: string, label: string, cells: CompareCell[], measure?: string): CompareRow =>
  ({ cells, differs: new Set(cells.map(({ text }) => text)).size > 1, key, label, ...(measure ? { measure } : {}) });

const stateText = (state: DealState) => (state.kind === "waiting" ? `Reply by ${endTime(state.replyBy)}` : dealWords(state, "BUYER").label);

// The history of decisions, as its address says it: /admin/history?person=faye&kind=homes&before=<entry>
import { labelOf } from "@liber/validators";

export const HISTORY_KINDS = [
  { label: "Homes", value: "homes" }, { label: "Documents and badges", value: "documents" }, { label: "Accounts and profiles", value: "people" },
  { label: "Reports", value: "reports" }, { label: "Documents opened", value: "opened" }, { label: "Everything else", value: "other" },
] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number]["value"];

export type HistoryQuery = {
  /** The last entry of the page before. */
  before: string;
  kind: HistoryKind | "";
  /** An account id, or part of a name or e-mail address. */
  person: string;
};

type Params = Record<string, string[] | string | undefined>;
const one = (value: string[] | string | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

export function historyQuery(params: Params): HistoryQuery {
  const [before, kind] = [one(params.before), one(params.kind)];
  return { before: /^[a-z0-9]{8,40}$/i.test(before) ? before : "", kind: labelOf(HISTORY_KINDS, kind) ? kind as HistoryKind : "", person: one(params.person).slice(0, 100) };
}

export function historyHref({ before = "", kind = "", person = "" }: Partial<HistoryQuery>) {
  const params = new URLSearchParams(Object.entries({ before, kind, person: person.trim() }).filter(([, value]) => value));
  return params.size ? `/admin/history?${params}` : "/admin/history";
}

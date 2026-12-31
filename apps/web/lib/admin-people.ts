// The list of people for admins, as its address says it: /admin/people?q=maya&role=buyer&state=suspended&page=2
import { labelOf } from "@liber/validators";

export const PEOPLE_ROLES = [{ label: "Buyers", value: "buyer" }, { label: "Sellers", value: "seller" }, { label: "Admins", value: "admin" }] as const;
/** First who got stuck on the way, then who was stopped. */
export const PEOPLE_STATES = [
  { label: "Not published yet", value: "draft" }, { label: "No verified home yet", value: "no-home" }, { label: "ID check not finished", value: "id" },
  { label: "On Plus or Pro", value: "plan" }, { label: "Waiting for approval", value: "waiting" }, { label: "Seller access on hold", value: "held" },
  { label: "Profile hidden", value: "hidden" }, { label: "Suspended", value: "suspended" }, { label: "Closed by them", value: "closed" },
] as const;
export const PEOPLE_PER_PAGE = 50;

export type PeopleQuery = { page: number; q: string; role: string; state: string };

type Params = Record<string, string[] | string | undefined>;
const one = (value: string[] | string | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/** Whatever an address says that does not exist is left out, so an old link still shows people. */
export function peopleQuery(params: Params): PeopleQuery {
  const known = (list: readonly { label: string; value: string }[], value: string) => (labelOf(list, value) ? value : "");
  return {
    page: Math.min(10_000, Math.max(1, Math.trunc(Number(one(params.page))) || 1)), q: one(params.q).slice(0, 100), role: known(PEOPLE_ROLES, one(params.role)),
    state: known(PEOPLE_STATES, one(params.state)),
  };
}

export function peopleHref({ page = 1, q = "", role = "", state = "" }: Partial<PeopleQuery>) {
  const params = new URLSearchParams(Object.entries({ page: page > 1 ? String(page) : "", q: q.trim(), role, state }).filter(([, value]) => value));
  return params.size ? `/admin/people?${params}` : "/admin/people";
}

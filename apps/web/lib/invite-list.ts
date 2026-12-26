// The address of a list of invites. Browser-safe: the choice of a home builds it too.

/** The parts of a list, one on the screen at a time. An invite nobody has answered waits, also while a review pauses it. */
export const PARTS = [{ label: "Waiting", part: "waiting" }, { label: "In contact", part: "open" }, { label: "Past", part: "past" }] as const;
export type Part = (typeof PARTS)[number]["part"];

/** Nobody goes further than this: 1,000 of them. */
export const MOST_STEPS = 50;

/** `homeId`: only the invites for this home. Without `show` the server chooses the part, see server/invites/lists.ts. */
export type Asked = { homeId?: string; show?: Part; steps: number };

/** Nonsense in the address is as good as nothing. */
export function askedFrom({ home, show, steps }: Record<string, string | string[] | undefined>): Asked {
  return {
    homeId: typeof home === "string" && home ? home : undefined,
    show: PARTS.find(({ part }) => part === show)?.part,
    steps: Math.min(Math.max(Math.trunc(Number(steps)) || 1, 1), MOST_STEPS),
  };
}

export function listHref(path: string, { homeId, show, steps = 1 }: Partial<Omit<Asked, "homeId">> & { homeId?: string | null }) {
  const query = new URLSearchParams();
  if (homeId) query.set("home", homeId);
  if (show) query.set("show", show);
  if (steps > 1) query.set("steps", String(steps));
  return `${path}${String(query) && `?${query}`}`;
}

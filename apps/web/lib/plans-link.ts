/** The page of plans, from where somebody has run out of room, and the way back there. */
export const plansFrom = (here: string) => `/pricing?next=${encodeURIComponent(here)}`;

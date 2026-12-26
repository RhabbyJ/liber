import type { SessionUser } from "../authz";
import { limit } from "../core/limit";
import { clientIpFromHeaders } from "../rate-limit";

const MINUTES = 60;
type Asking = { headers: Pick<Headers, "get">; viewer: null } | { headers?: Pick<Headers, "get">; viewer: SessionUser };

/** Counted per person, or per address for guests. */
const limitOf = (name: string, per: number, signedIn: number, guest: number) => ({ headers, viewer }: Asking) =>
  limit({ max: viewer ? signedIn : guest, name: `${name}${viewer ? "" : "-guest"}`, per }, viewer ? viewer.id : clientIpFromHeaders(headers));

/** Every look at the map, every filter and every page is one search. */
export const limitSearches = limitOf("search", 10 * MINUTES, 600, 300);
const inOneHour = limitOf("search-address", 60 * MINUTES, 60, 15);
const inOneDay = limitOf("search-address-day", 24 * 60 * MINUTES, 200, 60);
/** Looking up a street address costs money, and everybody shares what there is for a day. */
export const limitAddresses = async (who: Asking) => { await inOneHour(who); await inOneDay(who); };

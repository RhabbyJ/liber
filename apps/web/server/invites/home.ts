import type { DealRole } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { homeFacts, homeFromSnapshot, type HomeRow } from "../homes/facts";

/** `snapshot` is the home as it was when the invite or the letter was sent, `version` its propertyIdentityVersion then. `shown` is the deal's homeShown. */
type Sent = { shown: boolean; snapshot: unknown; version: number };

/**
 * The home of a deal as this side of it may see it: a seller their own as it is today, a buyer what homeForBuyer() leaves,
 * and both of them what was sent once it is another home.
 */
export function homeFor(role: DealRole, home: HomeRow, sent: Sent): HomeFacts {
  if (role === "BUYER") return homeForBuyer(home, sent).home;
  return home.identityVersion === sent.version ? homeFacts(home) : homeFromSnapshot(home.id, sent.snapshot);
}

/**
 * The home as its buyer may see it. `full` is the listing as it is today. Once it is not shown any more, was archived or
 * became another home, only the few facts are left that the invite came with, and nothing the seller changed since.
 */
export function homeForBuyer(home: HomeRow, { shown, snapshot, version }: Sent): { full: boolean; home: HomeFacts } {
  const full = !home.archivedAt && home.identityVersion === version && shown;
  const [now, then] = [homeFacts(home), homeFromSnapshot(home.id, snapshot)];
  return { full, home: full ? { ...now, ...(then.price && then.price !== now.price ? { priceAtInvite: then.price } : {}) } : then };
}

/** What a list needs of a home: the facts of one line and the cover. */
export type LineHome = Pick<HomeFacts, "address" | "baths" | "beds" | "city" | "id" | "isPast" | "isTest" | "lotSize" | "name" | "photos" | "price" | "priceAtInvite" | "squareFeet" | "state" | "type" | "zip">;

export function lineHome({ address, baths, beds, city, id, isPast, isTest, lotSize, name, photos, price, priceAtInvite, squareFeet, state, type, zip }: HomeFacts): LineHome {
  return { address, baths, beds, city, id, isPast, isTest, lotSize, name, photos: photos.slice(0, 1), price, priceAtInvite, squareFeet, state, type, zip };
}

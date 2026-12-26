import type { HomeChoice, NewInvite } from "../../server/invites/compose";

/**
 * Which home the form starts with: the one in the address, or else the best. When that one cannot be offered now, nothing
 * is chosen in its place, and `missing` is what to say about it: "gone" for a home that is not the seller's any more.
 */
export function firstHome({ homeId, homes }: Pick<NewInvite, "homeId" | "homes">, asked: string | null): { chosen: string | null; missing: HomeChoice | "gone" | null } {
  if (!asked) return { chosen: homeId, missing: null };
  const choice = homes.find(({ home }) => home.id === asked);
  return choice?.free ? { chosen: asked, missing: null } : { chosen: null, missing: choice ?? "gone" };
}

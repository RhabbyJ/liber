import { prisma } from "@liber/db";
import type { Area } from "../../lib/areas";
import { areaCatalogue } from "../areas/catalogue";
import { areasAt } from "../areas/home-areas";
import { notFound } from "../core/errors";
import { findAddresses } from "../homes/address";

export type Place = Pick<Area, "name" | "slug">;
type Position = { lat: number; lng: number };

/** The place a typed street address lies in: its neighborhood, otherwise its ZIP code, otherwise the city. */
export async function placeOfAddress(text: string, { guest = false }: { guest?: boolean } = {}): Promise<{ address: string; area: Place }> {
  const [hit] = await findAddresses(text, { guest });
  const area = hit && await placeAt(hit, ["neighborhood", "zip", "city"]);
  if (!hit || !area) throw notFound(`We don't know “${text.trim()}”. Try a city, a ZIP code or a full address.`);
  return { address: hit.line1, area };
}

/** The place somebody is in, by the name they would give it: their neighborhood or their city. */
export async function placeOfPosition(position: Position): Promise<{ area: Place }> {
  const area = await placeAt(position, ["neighborhood", "city", "zip"]);
  if (!area) throw notFound("You seem to be outside Los Angeles County. Type a place there to see its buyers.");
  return { area };
}

async function placeAt(position: Position, wanted: Area["type"][]): Promise<Place | undefined> {
  const [ids, { byId }] = await Promise.all([areasAt(prisma, position), areaCatalogue()]);
  const areas = ids.flatMap((id) => byId.get(id) ?? []);
  const area = wanted.flatMap((type) => areas.find((one) => one.type === type) ?? [])[0];
  return area && { name: area.name, slug: area.slug };
}

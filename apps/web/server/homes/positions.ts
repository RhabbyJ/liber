import { prisma } from "@liber/db";
import type { Job } from "../jobs/job";
import { locate, type Place } from "./place";

const BATCH = 50;
/** Failures after which the lookup counts as down. One alone can be about a strange address. */
const DOWN = 3;
/** The longest one lookup can take. */
const LOOKUP_MS = 5_000;

/**
 * Finds the place on the map of homes that were saved while nobody could look it up: until then they only count for their
 * ZIP code. Each is asked about once a day until there is an answer. That it has no place is an answer too.
 */
async function findPositions({ deadline }: { deadline: number }) {
  const homes = await prisma.sellerProperty.findMany({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { addressLine1: true, addressLine2: true, city: true, id: true, state: true, zip: true }, take: BATCH,
    where: { addressLine1: { not: null }, archivedAt: null, city: { not: null }, lat: null, locatedAt: null, zip: { not: null } },
  });
  const done = { failed: 0, found: 0, unknown: 0 };
  for (const { id, ...address } of homes) {
    if (done.failed === DOWN || Date.now() > deadline - LOOKUP_MS) break;
    const { lat, lng, locatedAt } = await locate(address as Place);
    // Not when the home got another address meanwhile.
    if (locatedAt) await prisma.sellerProperty.updateMany({ data: { lat, lng, locatedAt }, where: { ...address, id, locatedAt: null } });
    done[!locatedAt ? "failed" : lat === null ? "unknown" : "found"] += 1;
  }
  return done;
}

export const jobs: Job[] = [
  // Everywhere else the homes are made up, and asking costs the same.
  { every: 24 * 60, name: "Find homes on the map", run: async (context) => (process.env.VERCEL_ENV === "production" ? findPositions(context) : {}) },
];

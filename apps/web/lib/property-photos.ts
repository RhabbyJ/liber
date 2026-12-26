import type { HomeType } from "@liber/validators";

/** Photographs of no real home. They stand in for one without a photo, and the page says so. */
const SAMPLES: Record<HomeType, { count: number; name: string }> = {
  CONDO: { count: 2, name: "condo" },
  HOME: { count: 6, name: "house" },
  LAND: { count: 2, name: "land" },
  MANUFACTURED: { count: 2, name: "manufactured" },
  TOWNHOUSE: { count: 2, name: "townhouse" },
};

/** The sample for a home of this kind: always the same one for the same home, and not the same one for all. */
export function propertyPhotoSrc(type: HomeType, seed: string) {
  const { count, name } = SAMPLES[type];
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  return `/images/homes/${name}-${((hash >>> 0) % count) + 1}.webp`;
}

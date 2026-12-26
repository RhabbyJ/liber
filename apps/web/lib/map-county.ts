import type { MapBox } from "@liber/validators";

/** What "the whole county" shows: its mainland. The two islands lie far out and would halve everything else. */
export const COUNTY_BOX: MapBox = [-118.95, 33.7, -117.64, 34.83];

/** Whoever sees the whole mainland has not narrowed anything down, so the islands count as well. */
export const showsCounty = ([west, south, east, north]: MapBox) =>
  west <= COUNTY_BOX[0] + 0.01 && south <= COUNTY_BOX[1] + 0.01 && east >= COUNTY_BOX[2] - 0.01 && north >= COUNTY_BOX[3] - 0.01;

/** The county and not much more around it. `best` is what a map of the same size shows for it: a very low one cuts it off. */
export const isAboutTheCounty = ([west, south, east, north]: MapBox, best: MapBox) =>
  west <= Math.max(best[0], COUNTY_BOX[0]) + 0.01 && south <= Math.max(best[1], COUNTY_BOX[1]) + 0.01
  && east >= Math.min(best[2], COUNTY_BOX[2]) - 0.01 && north >= Math.min(best[3], COUNTY_BOX[3]) - 0.01
  && east - west < 2 * (best[2] - best[0]);

/**
 * The outline of Los Angeles County, small enough to be drawn before any map has loaded. Made from the reviewed boundary
 * (data/geography/los-angeles-county), simplified to about 90 metres. `origin` is a point in map units (see
 * lib/map-projection.ts), one step of the path is a millionth of the world.
 */
export const COUNTY = {
  origin: [0.1695, 0.3966],
  path: [
    "M2642 3293l49 -1 -1 -25 25 0 -1 -24 25 0 0 -25 24 0 0 -24 24 0 1 -145 158 0 0 -5 22 5 110 1 55 -4 192 2 -29 -25 -1 -48 -24 0 0 -25 48 -98 49 1 0 -63",
    " 88 16 16 -9 8 -54 30 -101 82 -237 14 -59 9 -21 90 -427 -38 -551 -1 -354 -19 0 -1 -894 -299 -3 -591 3 -988 10 -392 5 -1026 1 0 49 -50 0 -13 0 -18 -20",
    " -3 -14 11 -15 -40 -1 219 550 497 1225 12 95 0 78 -98 0 -1 242 -335 0 -423 314 -29 274 31 5 24 -2 123 16 37 13 48 58 44 36 45 21 42 7 33 -4 31 -11 21",
    " -10 41 -31 28 -14 22 -25 30 -6 23 -11 63 9 43 -7 23 2 40 -4 45 -16 5 -5 43 4 18 -3 2 -3 59 3 29 -6 21 4 47 -6 34 4 25 26 41 60 28 30 41 69 22 46 67",
    " 97 51 82 31 55 9 32 -18 23 -52 45 -43 52 -9 78 6 88 52 94 107 81 118 48 25 26 88 52 73 13 124 -13 55 -39 49 -52 198 -3 50 -8 93 -174 62 -41 -1 -21",
    " -13 -30 0 -14 30 -64 4 -20 33 -40 27 -16 -1 -40 12 -12 0 -37 12 0 0 -12 12 0 0 -12 12 0 0 -17 12 -1 0 -12 12 0 0 -12 24 0 0 -24zM866 4586l6 62 12 36",
    " 19 37 67 74 14 29 20 27 31 26 45 25 50 25 27 8 28 3 15 11 -2 6 -2 0 -5 19 5 62 5 34 14 31 5 20 16 33 47 61 21 24 19 14 47 28 43 13 45 13 77 10 43 -1",
    " 26 -5 23 7 24 1 12 11 50 24 54 16 44 7 40 -4 59 -16 32 -17 60 -44 23 -30 0 3 14 -35 9 -40 5 -33 -1 -33 -11 -51 -17 -50 -32 -57 -40 -34 -44 -51 -31",
    " -25 -6 -12 -13 -60 -15 -30 -45 -46 -26 -19 -25 -14 -23 -23 -27 -14 -95 -34 -49 -8 -17 -18 -27 -8 -30 -35 -42 -35 -41 -17 -44 0 -37 -31 -46 -18 -29 -4",
    " -36 2 -31 9 -26 -4 -34 3 -29 -12 -28 -1 -34 2 -38 9 -51 26 -32 35 -22 36 -9 22 -4 25zM838 6068l-1 44 11 47 10 21 3 20 70 0 26 114 37 80 37 45 9 31 1",
    " 32 23 60 25 39 36 43 10 21 25 33 26 68 29 41 21 19 53 37 23 9 19 16 18 21 28 23 29 39 25 22 31 17 41 15 53 1 32 -6 44 -22 20 -16 11 -15 8 -7 54 13 15",
    " 1 29 -4 54 -21 30 -24 28 -27 12 -18 24 -53 3 -34 -3 -29 -7 -23 -13 -29 -37 -47 -19 -14 -35 -38 3 0 -24 -15 -70 -68 -78 -58 -91 -95 -71 -51 -112 -162",
    " -5 -24 -12 -28 -34 -38 -20 -40 -25 -33 -51 -46 -29 -16 -71 -25 -31 -3 -36 4 -48 -3 -36 8 -24 8 -36 23 -27 27 -19 30 -13 28 -8 32z",
  ].join(""),
  step: 1e-6,
} as const;

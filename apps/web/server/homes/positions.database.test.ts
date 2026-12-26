import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { seller, undone } from "../test/database";
import { jobs } from "./positions";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** The lookup knows the first of these, answers nothing about the second, and is down for everything else. */
const KNOWN = "4100 Position St";
const UNKNOWN = "4102 Position St";
let asked: string[];
beforeEach(() => {
  asked = [];
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubGlobal("fetch", async (address: string) => {
    const street = new URL(address).searchParams.get("q")!.split(",")[0]!;
    asked.push(street);
    if (street === UNKNOWN) return Response.json({ features: [] });
    if (street !== KNOWN) throw new Error("down");
    return Response.json({ features: [{ properties: {
      context: { address: { address_number: "4100" }, place: { name: "Pasadena" }, postcode: { name: "91104" }, region: { region_code: "CA" } },
      coordinates: { latitude: 34.1684, longitude: -118.129 }, name: "4100 Position Street",
    } }] });
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Older than any other home on this computer, so the job begins with these and stops after them. */
let year = 1970;
const oldHome = async (tx: Tx, sellerId: string, addressLine1: string, more = {}) => (await tx.sellerProperty.create({
  data: { addressLine1, city: "Pasadena", createdAt: new Date(`${year++}-01-01`), ownerUserId: sellerId, propertyType: "HOME", state: "CA", zip: "91104", ...more }, select: { id: true },
})).id;
const run = () => jobs[0]!.run({ deadline: Date.now() + 15_000, now: new Date() });

it("a home that was saved while the lookup was down gets its place on the map later, and is asked about until there is an answer", () => undone(async (tx) => {
  const sellerId = await seller(tx);
  const strange = await oldHome(tx, sellerId, "4098 Position St");
  const known = await oldHome(tx, sellerId, KNOWN);
  const unknown = await oldHome(tx, sellerId, UNKNOWN);
  await oldHome(tx, sellerId, "4104 Position St", { archivedAt: new Date() });
  await oldHome(tx, sellerId, "4106 Position St", { lat: 34.1, lng: -118.1 });
  await oldHome(tx, sellerId, "4108 Position St", { locatedAt: new Date() });
  await oldHome(tx, sellerId, "4110 Position St");
  await oldHome(tx, sellerId, "4112 Position St");
  const placeOf = async (id: string) => { const { changedAt, lat, lng, locatedAt } = await tx.sellerProperty.findUniqueOrThrow({ where: { id } }); return { changedAt, isAnswered: locatedAt !== null, lat: lat && Number(lat), lng: lng && Number(lng) }; };
  const { changedAt } = await placeOf(known);

  expect(await run()).toEqual({ failed: 3, found: 1, unknown: 1 });
  expect(asked).toEqual(["4098 Position St", KNOWN, UNKNOWN, "4110 Position St", "4112 Position St"]);
  expect(await placeOf(known)).toEqual({ changedAt, isAnswered: true, lat: 34.1684, lng: -118.129 });
  expect(await placeOf(unknown)).toMatchObject({ isAnswered: true, lat: null });
  expect(await placeOf(strange)).toMatchObject({ isAnswered: false, lat: null });

  // The next day only those without an answer are asked about again.
  asked = [];
  expect(await run()).toMatchObject({ failed: 3, found: 0, unknown: 0 });
  expect(asked).toEqual(["4098 Position St", "4110 Position St", "4112 Position St"]);
}));

it("asks nobody where homes are made up", () => undone(async (tx) => {
  vi.stubEnv("VERCEL_ENV", "preview");
  await oldHome(tx, await seller(tx), KNOWN);
  expect(await run()).toEqual({});
  expect(asked).toEqual([]);
}));

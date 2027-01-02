import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { as, buyer, form, person, refusal, seller, sessionUser, undone } from "../test/database";
import { addHome as addByForm } from "./actions";
import { addHome } from "./add";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

const OAK = { city: null, street: "1200 Oak Street", type: "HOME" as const, unit: null, zip: "91104" };
const RECORD = { Records: [{
  IntRoomInfo: { BathCount: "2", BedroomsCount: "3" }, Parcel: { FIPSCode: "06037", UnformattedAPN: "77" }, PrimaryOwner: { Name1Full: "ELLISON NORA" }, PropertySize: { AreaBuilding: "1600", AreaLotSF: "6000" },
  PropertyUseInfo: { YearBuilt: "1924" }, Results: "YS02,YS04",
}], TotalRecords: 1, TransmissionResults: "" };
const PLACE = { features: [{ properties: {
  context: { address: { address_number: "1200" }, place: { name: "Pasadena" }, postcode: { name: "91104" }, region: { region_code: "CA" } },
  coordinates: { latitude: 34.1684, longitude: -118.129 }, name: "1200 Oak Street",
} }] };

let asked: URL[];
/** The address of the record they answer with, when it is not the one that was asked for. */
let recorded: { Address: string; Zip: string } | null;
beforeEach(() => {
  recorded = null;
  asked = [];
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
  vi.stubEnv("MELISSA_LICENSE_KEY", "");
  vi.stubGlobal("fetch", async (address: string) => {
    const at = new URL(address);
    asked.push(at);
    return Response.json(address.includes("mapbox") ? PLACE : { ...RECORD, Records: [{ ...RECORD.Records[0], PropertyAddress: recorded ?? { Address: at.searchParams.get("ff")!.split(",")[0], Zip: "91104" } }] });
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const rowOf = (tx: Tx, id: string) => tx.sellerProperty.findUniqueOrThrow({ where: { id } });
const userOf = async (tx: Tx, id: string) => (await sessionUser(tx, id))!;

describe("adding a home", () => {
  it("needs only an address in the county, and works without any lookup", () => undone(async (tx) => {
    const user = await userOf(tx, await seller(tx));
    const { homeId, known } = await addHome(user, { ...OAK, unit: "Unit 4" });
    expect(known).toBeNull();
    expect(await rowOf(tx, homeId)).toMatchObject({
      addressLine1: "1200 Oak St", addressLine2: "Unit 4", bedrooms: null, city: "Pasadena", lat: null, locatedAt: null, ownershipVerificationStatus: "NOT_SUBMITTED", ownerUserId: user.id, price: null, providerPropertyId: null, zip: "91104",
    });
    expect(await refusal(tx, () => addHome(user, { ...OAK, city: "San Diego", zip: "92101" }))).toMatchObject({ code: "INVALID", errors: { zip: "LiberDoor only covers Los Angeles County." } });
    // The town of the ZIP code, unless the seller writes another one.
    const cities = [];
    for (const [city, zip] of [[null, "91436"], ["LA", "91316"], ["playa del rey", "90293"], ["bixby hills", "90815"]] as const) cities.push((await rowOf(tx, (await addHome(user, { ...OAK, city, zip })).homeId)).city);
    expect(cities).toEqual(["Encino", "Los Angeles", "Playa del Rey", "Bixby Hills"]);
    expect(asked).toEqual([]);
  }));

  it("gets its place on the map and what public records know, marked as such", () => undone(async (tx) => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    vi.stubEnv("MELISSA_LICENSE_KEY", "key");
    const user = await userOf(tx, await seller(tx));
    const { homeId } = await addHome(user, { ...OAK, street: "1200 oak street" });
    const row = await rowOf(tx, homeId);
    expect(row).toMatchObject({ addressLine1: "1200 Oak St", bedrooms: 3, lotSize: 6_000, providerPropertyId: "06037-77", recordOwner: "ELLISON NORA", recordOwnerVersion: 1, squareFeet: 1_600, yearBuilt: 1924 });
    expect([Number(row.lat), Number(row.lng), Number(row.bathrooms)]).toEqual([34.1684, -118.129, 2]);
    expect(asked.find(({ host }) => host.includes("melissa"))!.searchParams.get("ff")).toBe("1200 Oak St, Pasadena, CA 91104");
    // The same address again costs nothing.
    await addHome(await userOf(tx, await seller(tx)), OAK);
    expect(asked).toHaveLength(2);
  }));

  it("takes nothing from a record of another address, however the question was put", () => undone(async (tx) => {
    vi.stubEnv("MELISSA_LICENSE_KEY", "key");
    const user = await userOf(tx, await seller(tx));
    for (const [at, street, unit] of [[{ Address: "1310 Oak St", Zip: "91104" }, "1311 Oak St", null], [{ Address: "1312 Oak St", Zip: "91001" }, "1312 Oak St", null], [{ Address: "1313 Oak St", Zip: "91104" }, "1313 Oak St", "Unit 4"]] as const) {
      recorded = at;
      const { homeId } = await addHome(user, { ...OAK, street, unit });
      expect(await rowOf(tx, homeId), street).toMatchObject({ bedrooms: null, providerPropertyId: null, recordOwner: null });
      await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    }
    recorded = { Address: "1314 OAK STREET APT 4", Zip: "91104-1234" };
    const { homeId } = await addHome(user, { ...OAK, street: "1314 Oak St", unit: "Unit 4" });
    expect(await rowOf(tx, homeId)).toMatchObject({ recordOwner: "ELLISON NORA" });
  }));

  it("does not wait for lookups that are down, and keeps no place that is not exactly this address", () => undone(async (tx) => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    vi.stubEnv("MELISSA_LICENSE_KEY", "key");
    const user = await userOf(tx, await seller(tx));
    const near = await addHome(user, { ...OAK, street: "1202 Oak St" });
    expect(await rowOf(tx, near.homeId)).toMatchObject({ addressLine1: "1202 Oak St", lat: null, locatedAt: expect.any(Date) });
    vi.stubGlobal("fetch", async () => { throw new Error("down"); });
    const down = await addHome(user, { ...OAK, street: "1204 Oak St" });
    expect(await rowOf(tx, down.homeId)).toMatchObject({ bedrooms: null, lat: null, locatedAt: null });
  }));

  it("opens the one this seller has already, however it was typed", () => undone(async (tx) => {
    const user = await userOf(tx, await seller(tx));
    const { homeId } = await addHome(user, { ...OAK, unit: "Unit 4B" });
    // The same request again, because its answer got lost: nothing to talk about.
    expect(await addHome(user, { ...OAK, unit: "Unit 4B" })).toEqual({ homeId, known: null });
    await tx.sellerProperty.update({ data: { createdAt: new Date(Date.now() - 300_000) }, where: { id: homeId } });
    expect(await addHome(user, { ...OAK, city: "pasadena", street: "1200 OAK ST.", unit: "Apt 4b" })).toEqual({ homeId, known: "listed" });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    expect(await addHome(user, { ...OAK, unit: "Unit 4B" })).toEqual({ homeId, known: "archived" });
    // Another unit is another home, and somebody else's home is nobody's business.
    expect((await addHome(user, { ...OAK, unit: "Unit 5" })).known).toBeNull();
    expect((await addHome(await userOf(tx, await seller(tx)), { ...OAK, unit: "Unit 4B" })).known).toBeNull();
  }));

  it("is for sellers, also before they are approved, but not while they are on hold", () => undone(async (tx) => {
    const pending = await person(tx, ["SELLER"]);
    expect((await addHome(await userOf(tx, pending), OAK)).known).toBeNull();
    await tx.sellerAccess.upsert({ create: { reason: "Reports", status: "SUSPENDED", userId: pending }, update: { reason: "Reports", status: "SUSPENDED" }, where: { userId: pending } });
    expect(await refusal(tx, async () => addHome(await userOf(tx, pending), { ...OAK, unit: "Unit 9" }))).toMatchObject({ code: "FORBIDDEN" });
    const { userId } = await buyer(tx);
    expect(await as(userId, () => addByForm(null, form({ street: OAK.street, type: "HOME", zip: OAK.zip })))).toMatchObject({ code: "NOT_FOUND", ok: false });
  }));

  it("does not keep the town in the street", () => undone(async (tx) => {
    const user = await userOf(tx, await seller(tx));
    const { homeId } = await addHome(user, { ...OAK, street: "1234 Broadway Los Angeles", zip: "90012" });
    expect(await tx.sellerProperty.findUniqueOrThrow({ select: { addressLine1: true, city: true }, where: { id: homeId } })).toEqual({ addressLine1: "1234 Broadway", city: "Los Angeles" });
  }));

  it("stops at fifty homes", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    await tx.sellerProperty.createMany({ data: Array.from({ length: 50 }, () => ({ ownerUserId: sellerId, propertyType: "HOME" as const })) });
    const user = await userOf(tx, sellerId);
    expect(await refusal(tx, () => addHome(user, OAK))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("50 homes") });
  }));

  it("goes on to its page, and back to where the seller came from only inside LiberDoor", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const add = (next: string, unit: string) => as(sellerId, () => addByForm(null, form({ next, street: OAK.street, type: "HOME", unit, zip: OAK.zip })));
    expect(await add("/buyers/b1?home=x", "1")).toEqual({ next: expect.stringMatching(/^\/seller\/properties\/\w+\/edit\?next=%2Fbuyers%2Fb1%3Fhome%3Dx$/), ok: true });
    for (const [index, next] of ["https://evil.example", "//evil.example", "/\\evil.example", ""].entries()) expect(await add(next, `2${index}`)).toMatchObject({ next: expect.stringMatching(/^\/seller\/properties\/\w+\/edit$/) });
    // One from another day is opened, and that is said.
    await tx.sellerProperty.updateMany({ data: { createdAt: new Date(Date.now() - 86_400_000) }, where: { ownerUserId: sellerId } });
    expect(await add("", "1")).toMatchObject({ message: "You have this home already", ok: true });
    // Wrong fields are named, and nothing is added.
    expect(await as(sellerId, () => addByForm(null, form({ street: "Oak Street", type: "HOME", zip: "91104" })))).toMatchObject({ errors: { street: "Start with the house number, like 1200 Oak St." }, ok: false });
  }));
});

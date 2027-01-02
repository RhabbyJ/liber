import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agreedTo, type Ending } from "../../lib/property-ending";
import { admin, homePaper, sentHome, told } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { withdrawInvite } from "../invites/actions";
import { endLetter } from "../loi/answer";
import { openDeal, seen, sentLetter } from "../loi/letters.test-helper";
import { as, buyer, form, home, invite, refusal, seller, sessionUser, undone, waitingDeal, write } from "../test/database";
import { jobs as cleaning } from "../uploads/jobs";
import { startUpload } from "../uploads/start";
import { arrive, fakeStorage, filesOf, smallPdf } from "../uploads/storage.test-helper";
import { finishUpload } from "../uploads/finish";
import { homePapers, homeState, rejectHome } from "../verification/homes";
import { archiveHome, changeAddress, deleteHome, returnHome, saveDescription, saveDetails, savePrice } from "./actions";
import * as change from "./change";

vi.mock("../uploads/storage", async () => (await import("../uploads/storage.test-helper")).fakeStorage);

let asked: URL[];
beforeEach(() => {
  asked = [];
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
  vi.stubEnv("MELISSA_LICENSE_KEY", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const rowOf = (tx: Tx, id: string) => tx.sellerProperty.findUniqueOrThrow({ where: { id } });
const phaseOf = async (tx: Tx, inviteId: string) => (await tx.$queryRaw<{ end: string | null; phase: string }[]>`SELECT phase, end_reason AS end FROM app_private.deals WHERE invite_id = ${inviteId}`)[0];
const photo = (tx: Tx, propertyId: string, id: string) => tx.propertyImage.create({ data: { id, propertyId, propertyIdentityVersion: 1, storagePath: `${propertyId}/${id}` } });
const nothing: Ending = { chats: 0, invites: 0, letters: [], photos: 0, proof: false, tours: [], which: false };
const UNPROVEN = { attestationVersion: null, authorityAttestedAt: null, authorityAttestedByUserId: null, authorityAttestedIdentityVersion: null, ownershipVerificationStatus: "NOT_SUBMITTED" } as const;
const OAK = { street: "1200 Oak St", zip: "91104" };

/** Lookups that know exactly this address. */
function lookups(street: string, { records }: { records?: { Records: object[] } } = {}) {
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
  if (records) vi.stubEnv("MELISSA_LICENSE_KEY", "key");
  const place = { features: [{ properties: {
    context: { address: { address_number: street.split(" ")[0] }, place: { name: "Pasadena" }, postcode: { name: "91104" }, region: { region_code: "CA" } },
    coordinates: { latitude: 34.1684, longitude: -118.129 }, name: street,
  } }] };
  const of = (at: URL) => records && { Records: records.Records.map((one) => ({ ...one, PropertyAddress: { Address: at.searchParams.get("ff")!.split(",")[0], Zip: "91104" } })) };
  vi.stubGlobal("fetch", async (address: string) => { const at = new URL(address); asked.push(at); return Response.json(address.includes("mapbox") ? place : of(at)); });
}

describe("the parts of a home", () => {
  it("save only themselves, and an emptied field is really empty", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { condition: "FIXER", description: "Sunny.", features: ["POOL"], hoaMonthly: 200, providerPropertyId: "77", yearBuilt: 1924 });
    const own = { homeId, version: 1 };
    await as(sellerId, async () => {
      expect(await saveDetails(null, form({ ...own, bathrooms: "2.5", bedrooms: "", features: ["GARAGE", "VIEW"], lotSize: "0.25", lotUnit: "acres", propertyType: "HOME", squareFeet: "1,850" }))).toEqual({ message: "Details saved", ok: true });
      expect(await savePrice(null, form({ ...own, price: "" }))).toEqual({ message: "Price removed", ok: true });
      expect(await saveDescription(null, form({ ...own, description: "Quiet street.\n\nBig garden." }))).toEqual({ message: "Description saved", ok: true });
    });
    const row = await rowOf(tx, homeId);
    expect(row).toMatchObject({ bedrooms: null, condition: null, description: "Quiet street.\n\nBig garden.", features: ["GARAGE", "VIEW"], hoaMonthly: null, lotSize: 10_890, price: null, providerPropertyId: null, squareFeet: 1_850, yearBuilt: null });
    // Facts and price do not make it another home.
    expect(row).toMatchObject({ identityVersion: 1, ownershipVerificationStatus: "APPROVED" });
  }));

  it("never put back what another device has changed since the page was opened", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { features: ["POOL"], providerPropertyId: "77", squareFeet: 1_600 });
    const was = JSON.stringify([["propertyType", "HOME"], ["bedrooms", "3"], ["bathrooms", "2"], ["squareFeet", "1600"], ["yearBuilt", ""], ["lotSize", ""], ["lotUnit", "sqft"], ["features", "POOL"]]);
    const boxes = { bathrooms: "2", bedrooms: "3", features: ["POOL"], homeId, lotSize: "", propertyType: "HOME", squareFeet: "1,600", version: 1, was };
    await tx.sellerProperty.update({ data: { bedrooms: 5, features: ["POOL", "VIEW"], yearBuilt: 1931 }, where: { id: homeId } });
    // "Looks right" on the older page, and then one change there.
    expect(await as(sellerId, () => saveDetails(null, form(boxes)))).toMatchObject({ ok: true });
    expect(await rowOf(tx, homeId)).toMatchObject({ bedrooms: 5, features: ["POOL", "VIEW"], providerPropertyId: null, yearBuilt: 1931 });
    expect(await as(sellerId, () => saveDetails(null, form({ ...boxes, squareFeet: "1,850" })))).toMatchObject({ ok: true });
    expect(await rowOf(tx, homeId)).toMatchObject({ bedrooms: 5, squareFeet: 1_850, yearBuilt: 1931 });

    // It has become land there: rooms are refused, the lot is not.
    await tx.sellerProperty.update({ data: { bathrooms: null, bedrooms: null, features: [], propertyType: "LAND", squareFeet: null, yearBuilt: null }, where: { id: homeId } });
    expect(await as(sellerId, () => saveDetails(null, form({ ...boxes, bedrooms: "4" })))).toMatchObject({ code: "HOME_CHANGED", ok: false });
    expect(await as(sellerId, () => saveDetails(null, form({ ...boxes, lotSize: "7,500" })))).toMatchObject({ ok: true });
    expect(await rowOf(tx, homeId)).toMatchObject({ bedrooms: null, features: [], lotSize: 7_500, propertyType: "LAND" });
  }));

  it("never write a description over one that was saved on another device", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { description: "Sunny." });
    const was = (description: string) => JSON.stringify([["description", description]]);
    const save = (description: string, before?: string) => as(sellerId, () => saveDescription(null, form({ description, homeId, version: 1, ...(before === undefined ? {} : { was: before }) })));
    const saved = async () => (await rowOf(tx, homeId)).description;
    const long = "Sunny.\nA long text from the phone.";
    expect(await save(long, was("Sunny."))).toMatchObject({ message: "Description saved" });
    expect(await save("Sunny. Near the park.", was("Sunny."))).toMatchObject({ code: "HOME_CHANGED", message: "This description was changed in the meantime. Copy your text, then reload the page.", ok: false });
    expect(await saved()).toBe(long);
    // The browser writes line breaks in its own way, and the same text twice is an answer that got lost.
    for (const before of ["Sunny.", long.replace("\n", "\r\n")]) expect(await save(long, was(before))).toMatchObject({ ok: true });
    expect(await save("Shorter.", was(long))).toMatchObject({ ok: true });
    // Where nobody knows what the box held, what is typed counts.
    for (const [index, before] of [undefined, "", "[]", "nonsense", was("Another text.")].entries()) expect(await save(`Text ${index}`, before)).toMatchObject({ ok: index < 4 });
    expect(await save("", was("Text 3"))).toMatchObject({ message: "Description removed" });
    expect(await saved()).toBeNull();
  }));

  it("say when something a buyer can see was changed last", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { addressLine1: "1100 Oak St", features: ["POOL", "VIEW"], hoaMonthly: 250, providerPropertyId: "77" });
    const own = { homeId, version: 1 };
    const facts = { ...own, bathrooms: "2", bedrooms: "3", features: ["POOL", "VIEW"], hoaMonthly: "250", propertyType: "HOME", squareFeet: "1,600" };
    const LONG_AGO = new Date("2026-01-05T18:00:00Z");
    const isNews = async (save: () => Promise<unknown>) => {
      await tx.sellerProperty.update({ data: { changedAt: LONG_AGO }, where: { id: homeId } });
      expect(await as(sellerId, save)).toMatchObject({ ok: true });
      return (await rowOf(tx, homeId)).changedAt > LONG_AGO;
    };
    expect(await isNews(() => savePrice(null, form({ ...own, price: "1,100,000" })))).toBe(false);
    expect(await isNews(() => savePrice(null, form({ ...own, price: "1,050,000" })))).toBe(true);
    // "Looks right" about what public records said.
    expect(await isNews(() => saveDetails(null, form(facts)))).toBe(false);
    expect(await isNews(() => saveDetails(null, form({ ...facts, bathrooms: "2.5" })))).toBe(true);
    expect(await isNews(() => saveDescription(null, form({ ...own, description: "Sunny." })))).toBe(true);
    expect(await isNews(() => saveDescription(null, form({ ...own, description: " Sunny. " })))).toBe(false);
    expect(await isNews(() => archiveHome(null, form({ homeId })))).toBe(false);
    expect(await isNews(() => returnHome(null, form({ homeId })))).toBe(false);
    const move = (street: string) => changeAddress(null, form({ ...own, agreed: agreedTo({ ...nothing, proof: true }), ...OAK, street }));
    expect(await isNews(() => move("1100 Oak Street"))).toBe(false);
    expect(await isNews(() => move("1200 Oak St"))).toBe(true);
  }));

  it("keep a price for as long as somebody is invited to the home", () => undone(async (tx) => {
    const { inviteId, propertyId, sellerId } = await waitingDeal(tx);
    const price = (typed: string) => as(sellerId, () => savePrice(null, form({ homeId: propertyId, price: typed, version: 1 })));
    expect(await price("")).toMatchObject({ code: "INVALID", errors: { price: "Buyers you invited go by this price. You can change it, but not remove it." } });
    expect(await price("1,050,000")).toMatchObject({ message: "Price saved" });
    await as(sellerId, () => withdrawInvite(null, form({ inviteId })));
    expect(await price("")).toMatchObject({ message: "Price removed" });
  }));

  it("are refused for a home that is archived, has another address by now, or belongs to somebody else", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const save = (who: string, version = 1) => as(who, () => savePrice(null, form({ homeId, price: "900,000", version })));
    expect(await save(await seller(tx))).toMatchObject({ code: "NOT_FOUND", ok: false });
    await tx.sellerProperty.update({ data: { addressLine1: "5 Other St" }, where: { id: homeId } });
    expect(await save(sellerId)).toMatchObject({ code: "HOME_CHANGED", ok: false });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    expect(await save(sellerId, 2)).toMatchObject({ code: "HOME_ARCHIVED", ok: false });
    expect(Number((await rowOf(tx, homeId)).price)).toBe(1_100_000);
  }));

  it("cannot be changed while the seller is on hold", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerAccess.update({ data: { reason: "Reports", status: "SUSPENDED" }, where: { userId: sellerId } });
    const user = (await sessionUser(tx, sellerId))!;
    for (const attempt of [
      () => change.savePrice(user, { homeId, version: 1 }, 900_000), () => change.saveDescription(user, { homeId, version: 1 }, { description: "Sunny." }), () => change.archiveHome(user, { homeId }),
      () => change.returnHome(user, { homeId }), () => change.deleteHome(user, { homeId }), () => change.changeAddress(user, { ...OAK, city: null, homeId, unit: null, version: 1 }),
    ]) expect(await refusal(tx, attempt)).toMatchObject({ code: "FORBIDDEN" });
  }));
});

describe("another address", () => {
  const move = (who: string, homeId: string, fields: Record<string, number | string> = {}) => as(who, () => changeAddress(null, form({ homeId, version: 1, ...OAK, ...fields })));

  it("written differently is the same home, and nothing ends", () => undone(async (tx) => {
    const { inviteId, propertyId, sellerId } = await waitingDeal(tx);
    await tx.sellerProperty.update({ data: { lat: 34.1, lng: -118.1, providerPropertyId: "77" }, where: { id: propertyId } });
    const { addressLine1 } = await rowOf(tx, propertyId);
    expect(await move(sellerId, propertyId, { city: "PASADENA", street: addressLine1!.replace("Ave", "avenue").toLowerCase(), zip: "91104-0001" })).toEqual({ data: { ask: null }, message: "Address saved", ok: true });
    const row = await rowOf(tx, propertyId);
    expect(row).toMatchObject({ addressLine1, bedrooms: 3, city: "Pasadena", identityVersion: 1, ownershipVerificationStatus: "APPROVED", providerPropertyId: "77" });
    expect(Number(row.lat)).toBe(34.1);
    expect(await phaseOf(tx, inviteId)).toMatchObject({ phase: "WAITING" });
  }));

  it.each([
    [{ street: "1234 1/2 Oak St" }, { street: "1234½ oak street" }, true], [{ street: "1234 Oak St" }, { street: "1234½ Oak St" }, false],
    [{ street: "24303 Woolsey Canyon Rd", unit: "Space 12" }, { street: "24303 Woolsey Canyon Road Sp 12" }, true], [{ street: "24303 Woolsey Canyon Rd", unit: "Lot 12" }, { street: "24303 Woolsey Canyon Rd #12" }, true],
    [{ street: "43500 10th St W" }, { street: "43500 10th St E" }, false],
  ])("%j and %j are one home: %s", (before, after, same) => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { id } = await tx.sellerProperty.create({ data: { addressLine1: before.street, addressLine2: "unit" in before ? before.unit : null, city: "Pasadena", ownerUserId: sellerId, propertyType: "HOME", state: "CA", zip: "91104" } });
    expect(await move(sellerId, id, after)).toMatchObject({ ok: true });
    expect((await rowOf(tx, id)).identityVersion).toBe(same ? 1 : 2);
  }));

  it("keeps the place on the map when only the unit is another one, and asks nobody for it", () => undone(async (tx) => {
    lookups("1200 Oak Street");
    const sellerId = await seller(tx);
    const { id } = await tx.sellerProperty.create({ data: { addressLine1: "1200 Oak St", city: "Pasadena", lat: 34.1, lng: -118.1, ownerUserId: sellerId, propertyType: "CONDO", state: "CA", zip: "91104" } });
    expect(await move(sellerId, id, { unit: "4B" })).toMatchObject({ data: { ask: null }, ok: true });
    const row = await rowOf(tx, id);
    expect([row.addressLine2, row.identityVersion, Number(row.lat), Number(row.lng)]).toEqual(["Unit 4B", 2, 34.1, -118.1]);
    expect(asked).toEqual([]);
    // Another street is looked up.
    await tx.sellerProperty.update({ data: { addressLine1: "1100 Oak St" }, where: { id } });
    expect(await move(sellerId, id, { version: 3 })).toMatchObject({ ok: true });
    expect(Number((await rowOf(tx, id)).lat)).toBe(34.1684);
    expect(asked).toHaveLength(1);
    // An address without a place on the map does not keep the one of the address before, and is asked about once.
    expect(await move(sellerId, id, { street: "1300 Oak St", version: 4 })).toMatchObject({ ok: true });
    expect(await rowOf(tx, id)).toMatchObject({ lat: null, lng: null, locatedAt: expect.any(Date) });
    expect(await move(sellerId, id, { street: "1300 Oak St", unit: "4B", version: 5 })).toMatchObject({ ok: true });
    expect(asked).toHaveLength(2);
    vi.stubGlobal("fetch", async () => { throw new Error("down"); });
    expect(await move(sellerId, id, { street: "1400 Oak St", version: 6 })).toMatchObject({ ok: true });
    expect(await rowOf(tx, id)).toMatchObject({ lat: null, lng: null, locatedAt: null });
  }));

  it("is looked up thirty times a day, and a unit as often as somebody likes", () => undone(async (tx) => {
    lookups("2400 Oak Street");
    const sellerId = await seller(tx);
    const { id } = await tx.sellerProperty.create({ data: { addressLine1: "1100 Oak St", city: "Pasadena", ownerUserId: sellerId, propertyType: "CONDO", state: "CA", zip: "91104" } });
    // Wrong and foreign ones do not count.
    expect(await move(sellerId, id, { zip: "92101" })).toMatchObject({ code: "INVALID" });
    expect(await move(await seller(tx), id)).toMatchObject({ code: "NOT_FOUND" });
    expect(await tx.$queryRaw`SELECT 1 FROM app_private.rate_limit_buckets WHERE namespace = 'home-locate-day' AND updated_at >= now()`).toEqual([]);
    expect(await move(sellerId, id, { street: "2400 Oak St" })).toMatchObject({ ok: true });
    expect(asked).toHaveLength(1);
    await tx.$executeRaw`UPDATE app_private.rate_limit_buckets SET hit_count = 30 WHERE namespace = 'home-locate-day'`;
    expect(await move(sellerId, id, { street: "2500 Oak St", version: 2 })).toMatchObject({ code: "RATE_LIMITED" });
    expect(asked).toHaveLength(1);
    expect(await move(sellerId, id, { street: "2400 Oak St", unit: "4B", version: 2 })).toMatchObject({ ok: true });
  }));

  it("takes the public records of the wrong address away, and brings those of the right one", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const facts = { ...UNPROVEN, addressLine1: "1100 Oak St", bathrooms: 4, bedrooms: 5, city: "Pasadena", hoaMonthly: 90, lotSize: 9_000, ownerUserId: sellerId, providerPropertyId: "66", propertyType: "HOME", squareFeet: 4_000, state: "CA", stories: 2, yearBuilt: 1990, zip: "91104" } as const;
    const [unknown, known, checked] = await Promise.all([facts, facts, { ...facts, providerPropertyId: null }].map((data, index) =>
      tx.sellerProperty.create({ data: { ...data, addressLine1: `11${index}0 Oak St` }, select: { id: true } })));
    expect(await move(sellerId, unknown!.id)).toMatchObject({ ok: true });
    expect(await rowOf(tx, unknown!.id)).toMatchObject({ bathrooms: null, bedrooms: null, lotSize: null, providerPropertyId: null, squareFeet: null, stories: null, yearBuilt: null });

    lookups("1300 Oak Street", { records: { Records: [{ IntRoomInfo: { BathCount: "1", BedroomsCount: "2" }, Parcel: { FIPSCode: "06037", UnformattedAPN: "88" }, PrimaryOwner: { Name1Full: "ELLISON NORA" }, PropertySize: { AreaBuilding: "1100" }, PropertyUseInfo: { YearBuilt: "1931" }, Results: "YS02" }] } });
    expect(await move(sellerId, known!.id, { street: "1300 Oak St" })).toMatchObject({ ok: true });
    expect(await rowOf(tx, known!.id)).toMatchObject({ bedrooms: 2, lotSize: null, providerPropertyId: "06037-88", recordOwner: "ELLISON NORA", recordOwnerVersion: 2, squareFeet: 1_100, stories: null, yearBuilt: 1931 });

    // What the seller has looked at themselves is theirs.
    expect(await move(sellerId, checked!.id, { street: "1400 Oak St" })).toMatchObject({ ok: true });
    expect(await rowOf(tx, checked!.id)).toMatchObject({ bedrooms: 5, lotSize: 9_000, providerPropertyId: null, recordOwner: "ELLISON NORA", yearBuilt: 1990 });
    expect(asked.filter(({ host }) => host.includes("melissa"))).toHaveLength(2);
  }));

  it("says exactly what ends, and ends it only after a yes to these numbers", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, propertyId, sellerId } = await waitingDeal(tx);
    await photo(tx, propertyId, "p1");
    await tx.invite.update({ data: { acceptedAt: new Date() }, where: { id: inviteId } });
    await write(tx, conversationId, buyerId);
    const ends = { ...nothing, chats: 1, photos: 1, proof: true, which: true };
    expect(await move(sellerId, propertyId)).toEqual({ data: { ask: ends }, ok: true });
    expect(await phaseOf(tx, inviteId)).toMatchObject({ phase: "OPEN" });

    // Another invite went out after the question: the seller is asked again.
    const second = await invite(tx, { profileId: (await buyer(tx, "Owen Hart")).profileId, propertyId, sellerId });
    const more = { ...ends, invites: 1 };
    expect(await move(sellerId, propertyId, { agreed: agreedTo(ends), other: "yes" })).toEqual({ data: { ask: more }, ok: true });
    expect(await move(sellerId, propertyId, { agreed: agreedTo(more), other: "yes" })).toMatchObject({ data: { ask: null }, ok: true });

    expect([await phaseOf(tx, inviteId), await phaseOf(tx, second.inviteId)]).toEqual([{ end: "HOME_CHANGED", phase: "ENDED" }, { end: "HOME_CHANGED", phase: "ENDED" }]);
    expect(await rowOf(tx, propertyId)).toMatchObject({ addressLine1: "1200 Oak St", authorityAttestedAt: null, identityVersion: 2, ownershipVerificationStatus: "NOT_SUBMITTED" });
    // The photo shows the other home.
    expect(await tx.propertyImage.findUnique({ where: { id: "p1" } })).toMatchObject({ propertyIdentityVersion: 1 });

    // The answer got lost, so the browser sends it again. The buyer hears once that it is over.
    expect(await move(sellerId, propertyId, { agreed: agreedTo(more), other: "yes" })).toMatchObject({ data: { ask: null }, ok: true });
    expect(await move(sellerId, propertyId, { street: "1300 Oak St" })).toMatchObject({ code: "HOME_CHANGED", ok: false });
    expect((await rowOf(tx, propertyId)).identityVersion).toBe(2);
    expect(await told(tx, buyerId)).toHaveLength(1);
  }));

  it("that was only mistyped ends what was agreed on, but costs no photo and no photo ID", () => undone(async (tx) => {
    const { propertyId, sellerId } = await waitingDeal(tx);
    await photo(tx, propertyId, "p1");
    const idPaper = await homePaper(tx, { homeId: propertyId, sellerId }, "GOVERNMENT_ID", { status: "APPROVED" });
    await homePaper(tx, { homeId: propertyId, sellerId }, "PROPERTY_ADDRESS_PROOF", { status: "APPROVED" });
    const { storageBucket, storagePath } = await tx.verificationDocument.findUniqueOrThrow({ where: { id: idPaper } });
    await fakeStorage.storeFile(storageBucket, storagePath, new Uint8Array([1]));
    const { data } = await move(sellerId, propertyId) as { data: { ask: Ending } };
    expect(data.ask).toEqual({ ...nothing, invites: 1, photos: 1, proof: true, which: true });
    expect(await move(sellerId, propertyId, { agreed: agreedTo(data.ask), other: "no" })).toMatchObject({ data: { ask: null }, ok: true });
    expect(await tx.propertyImage.findUnique({ where: { id: "p1" } })).toMatchObject({ propertyIdentityVersion: 2 });
    // The approval rests on the paper of the old address, so the new one gets a copy. The bill has to be another one.
    const papers = await homePapers(tx, { id: propertyId, identityVersion: 2 });
    expect([papers.photoId?.reviewStatus, papers.address]).toEqual(["PENDING", null]);
    expect(papers.photoId!.id).not.toBe(idPaper);
    expect(await tx.verificationDocument.findUnique({ where: { id: idPaper } })).toMatchObject({ propertyIdentityVersion: 1, reviewStatus: "APPROVED" });
  }));

  it("that is another home takes only the photo ID along, which is about the person", () => undone(async (tx) => {
    const { propertyId, sellerId } = await waitingDeal(tx);
    await photo(tx, propertyId, "p1");
    const paper = { homeId: propertyId, sellerId };
    const [idPaper, bill] = [await homePaper(tx, paper, "GOVERNMENT_ID"), await homePaper(tx, paper, "PROPERTY_ADDRESS_PROOF")];
    const { data } = await move(sellerId, propertyId) as { data: { ask: Ending } };
    expect(await move(sellerId, propertyId, { agreed: agreedTo(data.ask), other: "yes" })).toMatchObject({ data: { ask: null }, ok: true });
    expect(await tx.propertyImage.findUnique({ where: { id: "p1" } })).toMatchObject({ propertyIdentityVersion: 1 });
    expect(await tx.verificationDocument.findUnique({ where: { id: idPaper } })).toMatchObject({ propertyIdentityVersion: 2, reviewStatus: "PENDING" });
    // Nobody decides on the bill of a home that is not there anymore.
    expect(await tx.verificationDocument.findUnique({ where: { id: bill } })).toMatchObject({ propertyIdentityVersion: 1, reviewStatus: "WITHDRAWN" });
  }));

  it("takes a copy of a photo ID that somebody has looked at, and nothing waits at the former one", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora);
    const paperOf = (id: string) => tx.verificationDocument.findUniqueOrThrow({ where: { id } });
    const { storageBucket, storagePath } = await paperOf(idPaper);
    await fakeStorage.storeFile(storageBucket, storagePath, new Uint8Array([1]));
    // The bill was refused. The ID still counts, and that is part of the decision.
    const sent = await rowOf(tx, homeId);
    await rejectHome(avery, { propertyId: homeId, reason: "PAPER_OLD", seen: homeState(sent, await homePapers(tx, sent)) });
    expect(await paperOf(idPaper)).toMatchObject({ reviewStatus: "PENDING" });

    expect(await move(nora, homeId)).toMatchObject({ data: { ask: null }, ok: true });
    const papers = await homePapers(tx, { id: homeId, identityVersion: 2 });
    expect([papers.photoId?.reviewStatus, papers.photoId?.id === idPaper, papers.address]).toEqual(["PENDING", false, null]);
    expect([await paperOf(idPaper), await paperOf(addressPaper)]).toMatchObject([
      { propertyIdentityVersion: 1, reviewStatus: "WITHDRAWN" }, { propertyIdentityVersion: 1, reviewStatus: "REJECTED" },
    ]);
  }));

  it("is only a correction while nobody was invited: photos and papers go along, also those on their way and in review", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
    await photo(tx, homeId, "p1");
    const paper = await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID");
    const user = (await sessionUser(tx, sellerId))!;
    const bytes = await smallPdf();
    const bill = { id: randomUUID(), name: "bill.pdf", purpose: { evidence: "PROPERTY_ADDRESS_PROOF", homeId, kind: "OWNERSHIP", version: 1 }, size: bytes.length, type: "application/pdf" } as const;
    const open = await startUpload(user, bill);

    expect(await move(sellerId, homeId)).toEqual({ data: { ask: null, review: true }, message: "Address saved. Send your home for review again.", ok: true });
    expect(await rowOf(tx, homeId)).toMatchObject({ authorityAttestedAt: null, identityVersion: 2, ownershipVerificationStatus: "NOT_SUBMITTED" });
    expect(await tx.propertyImage.findUnique({ where: { id: "p1" } })).toMatchObject({ propertyIdentityVersion: 2 });
    expect(await tx.verificationDocument.findUnique({ where: { id: paper } })).toMatchObject({ propertyIdentityVersion: 2, reviewStatus: "PENDING" });
    if ("url" in open) arrive(open.url, bytes);
    expect(await finishUpload(user, bill.id)).toEqual({ documentId: bill.id });
    expect((await homePapers(tx, { id: homeId, identityVersion: 2 })).address?.id).toBe(bill.id);
  }));

  it("of a home that is only open for testing says that this ends", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED", testApprovedVersion: 1 }, where: { id: homeId } });
    expect(await move(sellerId, homeId)).toEqual({ data: { ask: { ...nothing, proof: true } }, ok: true });
  }));

  it("cannot be the one of another home of this seller, nor lie outside the county", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const other = await home(tx, sellerId, { addressLine1: "1200 Oak Street" });
    expect(await move(sellerId, homeId)).toMatchObject({ code: "CONFLICT", message: "You have this home on your list already." });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: other } });
    expect(await move(sellerId, homeId)).toMatchObject({ code: "CONFLICT", message: "You have this home already, in your archive." });
    expect(await move(sellerId, homeId, { zip: "92101" })).toMatchObject({ code: "INVALID", errors: { zip: expect.any(String) } });
    expect((await rowOf(tx, homeId)).identityVersion).toBe(1);
  }));
});

describe("archiving", () => {
  const archive = (who: string, homeId: string, agreed = "") => as(who, () => archiveHome(null, form({ agreed, homeId })));
  const bringBack = (who: string, homeId: string) => as(who, () => returnHome(null, form({ homeId })));

  it("asks first when invites or chats end, and the home comes back without them", () => undone(async (tx) => {
    const { buyerId, inviteId, propertyId, sellerId } = await waitingDeal(tx);
    const ends = { ...nothing, invites: 1 };
    expect(await archive(sellerId, propertyId)).toEqual({ data: { ask: ends }, ok: true });
    expect((await rowOf(tx, propertyId)).archivedAt).toBeNull();
    expect(await archive(sellerId, propertyId, agreedTo(ends))).toEqual({ data: { ask: null }, ok: true });
    expect(await phaseOf(tx, inviteId)).toEqual({ end: "HOME_ARCHIVED", phase: "ENDED" });
    expect(await archive(sellerId, propertyId, agreedTo(ends))).toEqual({ data: { ask: null }, ok: true });
    expect(await told(tx, buyerId)).toHaveLength(1);

    for (let sent = 0; sent < 2; sent += 1) expect(await bringBack(sellerId, propertyId)).toEqual({ message: "Home is back on your list", ok: true });
    expect(await rowOf(tx, propertyId)).toMatchObject({ archivedAt: null, identityVersion: 1, ownershipVerificationStatus: "APPROVED" });
    expect(await phaseOf(tx, inviteId)).toMatchObject({ phase: "ENDED" });
  }));

  it("names a letter that waits or is agreed on, and a tour, before they end with it", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, propertyId, sellerId } = await sentLetter(tx);
    const ask = async () => (await archive(sellerId, propertyId) as { data: { ask: Ending } }).data.ask;
    expect(await ask()).toEqual({ ...nothing, chats: 1, letters: [{ name: "Maya", state: "mine" }] });
    const before = agreedTo(await ask());
    await endLetter(sellerId, "agree", await seen(tx, letterId));
    const startsAt = new Date(Date.now() + 86_400_000);
    await tx.tour.create({ data: {
      clientActionId: randomUUID(), conversationId, decidedAt: new Date(), decidedByUserId: sellerId, durationMinutes: 30, proposedByUserId: buyerId, slots: [startsAt], startsAt, status: "CONFIRMED",
    } });
    const ends = { ...nothing, chats: 1, letters: [{ name: "Maya", state: "aligned" as const }], tours: [{ at: startsAt.toISOString(), name: "Maya" }] };
    // Agreed to the letter that waited, not to losing the terms.
    expect(await archive(sellerId, propertyId, before)).toEqual({ data: { ask: ends }, ok: true });
    expect(await archive(sellerId, propertyId, agreedTo(ends))).toEqual({ data: { ask: null }, ok: true });
    expect((await rowOf(tx, propertyId)).archivedAt).not.toBeNull();
  }));

  it("happens at once when nothing ends, and only to one's own home", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const stranger = await seller(tx);
    expect(await archive(stranger, homeId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await archive(sellerId, homeId)).toEqual({ data: { ask: null }, ok: true });
    expect(await bringBack(stranger, homeId)).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("is not undone while the same address is on the list again, nor while the list is full", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { addressLine1: "1200 Oak St" });
    await archive(sellerId, homeId);
    const twin = await home(tx, sellerId, { addressLine1: "1200 Oak Street" });
    expect(await bringBack(sellerId, homeId)).toMatchObject({ code: "CONFLICT", message: "You have this home on your list already." });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: twin } });
    await tx.sellerProperty.createMany({ data: Array.from({ length: 50 }, () => ({ ownerUserId: sellerId, propertyType: "HOME" as const })) });
    expect(await bringBack(sellerId, homeId)).toMatchObject({ code: "CONFLICT", message: "You have 50 homes, and LiberDoor has room for 50. For one more, archive one." });
    expect((await rowOf(tx, homeId)).archivedAt).not.toBeNull();
  }));

  it("never leaves one address verified on two accounts", () => undone(async (tx) => {
    const [first, second] = [await seller(tx), await seller(tx, "Omar Haddad")];
    const homeId = await home(tx, first, { addressLine1: "1200 Oak St" });
    await archive(first, homeId);
    const theirs = await home(tx, second, { addressLine1: "1200 Oak Street" });
    expect(await bringBack(first, homeId)).toEqual({ message: "Home is back on your list. It has to be verified again.", ok: true });
    expect(await rowOf(tx, homeId)).toMatchObject({ ...UNPROVEN, archivedAt: null, identityVersion: 1 });
    expect(await rowOf(tx, theirs)).toMatchObject({ ownershipVerificationStatus: "APPROVED" });
    expect(await told(tx, second)).toEqual([]);
  }));
});

it("a home that was sold here has to be verified again when it comes back", () => undone(async (tx) => {
  const { letterId, propertyId, sellerId } = await sentLetter(tx);
  await tx.loiNegotiation.update({ data: { closedAt: new Date(), contractAt: new Date(), outcomeByUserId: sellerId, saleClosedAt: new Date(), status: "TERMS_ALIGNED" }, where: { id: letterId } });
  await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: propertyId } });
  expect(await as(sellerId, () => returnHome(null, form({ homeId: propertyId })))).toEqual({ message: "Home is back on your list. It has to be verified again.", ok: true });
  expect(await rowOf(tx, propertyId)).toMatchObject(UNPROVEN);
}));

describe("deleting", () => {
  const remove = (who: string, homeId: string) => as(who, () => deleteHome(null, form({ homeId })));

  it("takes an archived home away with its photos, its papers and their files", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: UNPROVEN, where: { id: homeId } });
    const photoId = randomUUID();
    await photo(tx, homeId, photoId);
    await fakeStorage.storeFile("property-images", `${homeId}/${photoId}/320.webp`, new Uint8Array([1]));
    // One of them was replaced while it was in review, for an address that has changed since.
    const papers = [await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID"), await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF")];
    await tx.verificationDocument.update({ data: { propertyIdentityVersion: 7, reviewStatus: "WITHDRAWN" }, where: { id: papers[1] } });
    const paths = await tx.verificationDocument.findMany({ select: { storageBucket: true, storagePath: true }, where: { id: { in: papers } } });
    for (const { storageBucket, storagePath } of paths) await fakeStorage.storeFile(storageBucket, storagePath, new Uint8Array([1]));
    expect(await remove(sellerId, homeId)).toMatchObject({ code: "CONFLICT" }); // still on the list
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: homeId } });
    expect(await remove(await seller(tx, "Omar Haddad"), homeId)).toMatchObject({ ok: true });
    expect(await tx.sellerProperty.count({ where: { id: homeId } })).toBe(1);

    for (let sent = 0; sent < 2; sent += 1) expect(await remove(sellerId, homeId)).toEqual({ message: "Home deleted", ok: true });
    expect([await tx.sellerProperty.count({ where: { id: homeId } }), await tx.propertyImage.count({ where: { propertyId: homeId } }), await tx.verificationDocument.count({ where: { id: { in: papers } } })]).toEqual([0, 0, 0]);
    // For the database the whole test is one moment.
    await tx.uploadSession.updateMany({ data: { expiresAt: new Date(Date.now() - 60_000) }, where: { id: { in: [photoId, ...papers] }, status: "UPLOADED" } });
    await cleaning.find(({ name }) => name === "Clear unfinished uploads")!.run({ deadline: Date.now() + 20_000, now: new Date() });
    expect(filesOf(photoId)).toEqual([]);
    for (const { storageBucket, storagePath } of paths) expect(await fakeStorage.readFile(storageBucket, storagePath)).toBeNull();
  }));

  it("is not for a home that somebody was invited to, or that was sent for review", () => undone(async (tx) => {
    const { inviteId, propertyId, sellerId } = await waitingDeal(tx);
    await as(sellerId, () => withdrawInvite(null, form({ inviteId })));
    const inReview = await home(tx, sellerId);
    await tx.sellerProperty.updateMany({ data: { archivedAt: new Date() }, where: { id: { in: [inReview, propertyId] } } });
    await tx.sellerProperty.update({ data: UNPROVEN, where: { id: propertyId } });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: inReview } });
    for (const id of [propertyId, inReview]) expect(await remove(sellerId, id)).toMatchObject({ code: "CONFLICT", message: "This home can't be deleted, only archived." });
  }));
});

it("an open deal with nothing agreed on is only counted", () => undone(async (tx) => {
  const { propertyId, sellerId } = await openDeal(tx);
  const user = (await sessionUser(tx, sellerId))!;
  expect(await change.archiveHome(user, { homeId: propertyId })).toEqual({ ask: { ...nothing, chats: 1 } });
}));

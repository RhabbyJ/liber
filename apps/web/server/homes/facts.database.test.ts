import { describe, expect, it } from "vitest";
import { homeFactList } from "../../lib/home-text";
import { areasAt, areasOfHomes, liesIn } from "../areas/home-areas";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { buyer, home, invite, seller, undone } from "../test/database";
import { homeFor } from "../invites/home";
import { homeFacts, homeFromSnapshot, homeSelect } from "./facts";
import { myHomes } from "./mine";

describe("a home", () => {
  it("is shown with its unit, and as it was when it was sent once it is another one", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { profileId } = await buyer(tx);
    const id = await home(tx, sellerId, { addressLine1: "12 Test Way", addressLine2: "Unit 4", bathrooms: 2.5, features: ["YARD", "GARAGE", "UNKNOWN"], propertyType: "CONDO" });
    await tx.sellerProperty.update({ data: { lat: 34.1478, lng: -118.1445 }, where: { id } });
    const row = await tx.sellerProperty.findUniqueOrThrow({ select: homeSelect, where: { id } });
    const facts = homeFacts(row);
    expect(facts).toMatchObject({ address: "12 Test Way, Unit 4", at: [-118.1445, 34.1478], baths: 2.5, features: ["GARAGE", "YARD"], name: "12 Test Way, Unit 4", photos: [], price: 1_100_000, type: "CONDO" });
    expect(homeFactList(facts).find(({ key }) => key === "perFoot")?.value).toBe("$688");

    const { conversationId } = await invite(tx, { profileId, propertyId: id, sellerId });
    const { propertySnapshot } = await tx.conversation.findUniqueOrThrow({ select: { propertySnapshot: true }, where: { id: conversationId } });
    await tx.sellerProperty.update({ data: { addressLine1: "99 Other Street", lat: 34.2, lng: -118.2, price: 5 }, where: { id } });
    const changed = await tx.sellerProperty.findUniqueOrThrow({ select: homeSelect, where: { id } });
    // Whoever was invited to the old address never learns where the new one is.
    const sent = (version: number) => ({ shown: true, snapshot: propertySnapshot, version });
    expect(homeFor("SELLER", changed, sent(1))).toMatchObject({ at: null, baths: 2.5, isPast: true, name: "12 Test Way, Unit 4", price: 1_100_000 });
    const today = homeFor("SELLER", changed, sent(2));
    expect(today).toMatchObject({ at: [-118.2, 34.2], name: "99 Other Street, Unit 4", price: 5 });
    expect(today).not.toHaveProperty("isPast");
  }));

  it("survives snapshots from before the rebuild", () => {
    expect(homeFromSnapshot("h", { bathrooms: "2", condition: "Well maintained", features: ["attached garage", "POOL"], location: "Pasadena", price: "925000" }))
      .toMatchObject({ baths: 2, beds: null, condition: null, features: ["POOL"], name: "Pasadena", price: 925_000, type: "HOME" });
    for (const nothing of [null, { price: 0 }]) expect(homeFromSnapshot("h", nothing)).toMatchObject({ name: "House", price: null });
  });

  it("says which of a seller's homes can invite", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const ready = await home(tx, sellerId);
    const waiting = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: waiting } });
    const archived = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: archived } });
    expect((await myHomes(sellerId)).map((mine) => [mine.id, mine.ready])).toEqual([[ready, true], [waiting, false]]);
    await tx.sellerProperty.update({ data: { testApprovedVersion: 1 }, where: { id: waiting } });
    expect(new Map((await myHomes(sellerId)).map((mine) => [mine.id, [mine.ready, mine.isTest]]))).toEqual(new Map([[ready, [true, false]], [waiting, [true, true]]]));
  }));
});

describe("areas", () => {
  it("know where a home lies, by position or by ZIP code", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const exact = await home(tx, sellerId, { lat: 34.1684, lng: -118.129 });
    const byZip = await home(tx, sellerId);
    const nowhere = await home(tx, sellerId, { city: null, zip: null });
    const areas = await areasOfHomes(tx, [exact, byZip, nowhere]);
    const id = async (slug: string) => ({ id: (await tx.serviceArea.findFirstOrThrow({ where: { slug } })).id });
    const [pasadena, zip, glendale] = [await id("pasadena"), await id("91104"), await id("glendale")];
    for (const found of [areas.get(exact), areas.get(byZip)]) {
      expect(liesIn(found, [pasadena])).toBe(true);
      expect(liesIn(found, [zip])).toBe(true);
      expect(liesIn(found, [glendale])).toBe(false);
      expect(liesIn(found, [glendale, pasadena])).toBe(true);
    }
    expect(liesIn(areas.get(nowhere), [pasadena])).toBeNull();
  }));

  it("name every place around a position, the smallest first", () => undone(async (tx) => {
    const slugs = async (lat: number, lng: number) => {
      const ids = await areasAt(tx, { lat, lng });
      const rows = await tx.serviceArea.findMany({ select: { id: true, slug: true }, where: { id: { in: ids } } });
      return ids.map((id) => rows.find((row) => row.id === id)!.slug);
    };
    expect(await slugs(34.1684, -118.129)).toEqual(["91104", "pasadena", "san-gabriel-valley", "los-angeles-county"]);
    expect(await slugs(32.7157, -117.1611)).toEqual([]); // San Diego
  }));
});

describe("a buyer", () => {
  it("is a first name, a budget and wishes, never an account", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { bathroomsMin: 2.5, bio: "  ", mustHaves: ["POOL"] });
    const facts = buyerFacts(await tx.buyerProfile.findUniqueOrThrow({ select: buyerSelect, where: { id: profileId } }));
    expect(facts).toMatchObject({ bio: null, person: { name: "Maya R." }, wishes: { areas: [{ name: "Pasadena", slug: "pasadena" }], bathroomsMin: 2.5, budgetMax: 1_200_000, mustHaves: ["POOL"] } });
    expect(JSON.stringify(facts)).not.toMatch(new RegExp(`Rivera|${userId}|@`));
  }));

  it("was here on a day, and nobody learns the hour", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { lastRefreshedAt: new Date("2026-12-20T10:00:00Z") });
    await tx.user.update({ data: { lastActiveAt: new Date("2026-12-24T06:14:33.120Z") }, where: { id: userId } });
    const facts = buyerFacts(await tx.buyerProfile.findUniqueOrThrow({ select: buyerSelect, where: { id: profileId } }));
    // Late in the evening of the 23rd in Los Angeles.
    expect(facts.activeAt).toBe("2026-12-23T12:00:00Z");
    expect(JSON.stringify(facts)).not.toMatch(/:14:33|2026-12-20/);
  }));
});

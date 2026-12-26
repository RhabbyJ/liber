import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SHOWN_A_DAY } from "../../lib/search-answer";
import type { Tx } from "../core/db";
import { blockPerson } from "../deals/deals";
import { changeMarks } from "../search/marks";
import { admin, alone, approvedSeller, DEAR, QUIET, wants } from "../search/search.test-helper";
import { home, invite, person, seller, sessionUser } from "../test/database";
import { openBuyers } from "./access";
import { similarBuyers } from "./similar";

/** Nobody else in the local database looks for anything like it. */
const DEARLY = { budgetMax: DEAR };
const namesOf = (cards: { person: { name: string } }[] | null) => cards?.map(({ person: { name } }) => name.split(" ")[0]);
const suspend = (tx: Tx, id: string) => tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id } });

describe("similar buyers", () => {
  it("want one of the same places, the same kind of home, and can pay about the same", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const maya = await wants(tx, "Maya Rivera", ["pasadena", QUIET], { ...DEARLY, budgetMin: 30_000_000, homeTypes: ["HOME", "CONDO"] });
    await wants(tx, "Both Places", [QUIET, "pasadena"], { budgetMax: 42_000_000 });
    await wants(tx, "Near Budget", ["pasadena"], { budgetMax: 38_000_000 });
    await wants(tx, "Zip Code", ["91104"], { budgetMax: 41_000_000 }); // lies in Pasadena
    await wants(tx, "Venice Only", ["venice"], DEARLY);
    await wants(tx, "Land Only", ["pasadena"], { ...DEARLY, homeTypes: ["LAND"] });
    await wants(tx, "Rich One", ["pasadena"], { budgetMax: 56_000_000 });
    await wants(tx, "Below It", ["pasadena"], { budgetMax: 29_000_000 }); // ends where Maya's budget has not begun
    await wants(tx, "Above It", ["pasadena"], { budgetMax: 50_000_000, budgetMin: 37_500_000 });
    // More places in common first, then the nearer budget.
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Both", "Near", "Zip"]);
  }));

  it("whoever is open to a whole region doesn't push out the ones who name the same places", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const near = (budget: number) => ({ budgetMax: DEAR + budget });
    const maya = await wants(tx, "Maya Rivera", ["pasadena", "glendale", "burbank"], near(0));
    const omar = await wants(tx, "Omar Reed", [QUIET], near(0));
    for (const name of ["Any One", "Any Two", "Any Three", "Any Four"]) await wants(tx, name, ["los-angeles-county"], near(0));
    await wants(tx, "Same Three", ["pasadena", "glendale", "burbank"], near(10_000));
    await wants(tx, "Two Places", ["pasadena", "glendale"], near(20_000));
    await wants(tx, "One Place", ["glendale"], near(30_000));
    await wants(tx, "Quiet Too", [QUIET], near(40_000));
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Same", "Two", "One", "Any"]);
    expect(namesOf(await similarBuyers(viewer, omar.profileId))).toEqual(["Quiet", "Any", "Any", "Any"]);
  }));

  it("leave out everybody this seller could not find on the map either", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const maya = await wants(tx, "Maya Rivera", ["pasadena"], DEARLY);
    const named = (name: string) => wants(tx, `${name} Test`, ["pasadena"], DEARLY);
    const [hidden, blocked, blocking, paused, review, suspended] = [await named("Hidden"), await named("Blocked"), await named("Blocking"), await named("Paused"), await named("Review"), await named("Suspended")];
    // The seller looks for a home too, and others find them.
    const { profileId: own } = await named("Self");
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: viewer.id } });
    await tx.buyerProfile.update({ data: { userId: viewer.id }, where: { id: own } });
    expect((await openBuyers(randomUUID(), [own])).has(own)).toBe(true);
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toHaveLength(4);

    await changeMarks(viewer, hidden.profileId, { mark: "HIDDEN" });
    await blockPerson(tx, { blockedId: blocked.userId, blockerId: viewer.id });
    await blockPerson(tx, { blockedId: viewer.id, blockerId: blocking.userId });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: paused.profileId } });
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: review.profileId } });
    await suspend(tx, suspended.userId);
    expect(await similarBuyers(viewer, maya.profileId)).toEqual([]);
    // What one seller hid is still there for another.
    expect(namesOf(await similarBuyers(await approvedSeller(tx), maya.profileId))).toEqual(expect.arrayContaining(["Hidden", "Blocked", "Blocking"]));
  }));

  it("are for whoever may open the buyer, and nobody else learns that there is one", () => alone(async (tx) => {
    const maya = await wants(tx, "Maya Rivera", ["pasadena"], DEARLY);
    const omar = await wants(tx, "Omar Reed", ["pasadena"], DEARLY);
    const [viewer, waiting] = [await approvedSeller(tx), await seller(tx, "Paul Pending")];
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: waiting } });
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Omar"]);
    expect(namesOf(await similarBuyers(await admin(tx), maya.profileId))).toEqual(["Omar"]);
    for (const id of [waiting, omar.userId, maya.userId, await person(tx, ["BUYER"])]) expect(await similarBuyers((await sessionUser(tx, id))!, maya.profileId)).toBeNull();
    expect(await similarBuyers(viewer, "never-existed")).toBeNull();
    await blockPerson(tx, { blockedId: viewer.id, blockerId: maya.userId });
    expect(await similarBuyers(viewer, maya.profileId)).toBeNull();
    // Somebody who paused in the middle of a conversation is still open for the seller they talk to.
    const talking = await approvedSeller(tx);
    await invite(tx, { profileId: maya.profileId, propertyId: await home(tx, talking.id), sellerId: talking.id });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: maya.profileId } });
    expect(namesOf(await similarBuyers(talking, maya.profileId))).toEqual(["Omar"]);
  }));

  it("begin with the ones the seller's own home fits, then those who miss by little, and are four at most", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { bedrooms: 3, price: DEAR - 1_000 });
    const theirs = await home(tx, (await approvedSeller(tx)).id, { bedrooms: 9, price: DEAR - 1_000 });
    const maya = await wants(tx, "Maya Rivera", ["pasadena"], DEARLY);
    await wants(tx, "Far Off", ["pasadena"], { ...DEARLY, bedroomsMin: 7 });
    await wants(tx, "Close By", ["pasadena"], { bedroomsMin: 4, budgetMax: DEAR + 1_000 });
    await wants(tx, "Fits Well", ["pasadena"], { bedroomsMin: 3, budgetMax: DEAR + 2_000 });
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Far", "Close", "Fits"]);
    const compared = (await similarBuyers(viewer, maya.profileId, homeId))!;
    expect(namesOf(compared)).toEqual(["Fits", "Close", "Far"]);
    expect(compared[0]!.match!.every(({ result }) => result !== "misses")).toBe(true);
    // Somebody else's home compares with nothing, and nothing about it gets out.
    const without = (await similarBuyers(viewer, maya.profileId, theirs))!;
    expect([namesOf(without), without[0]!.match]).toEqual([["Far", "Close", "Fits"], null]);
    for (const name of ["More A", "More B", "More C"]) await wants(tx, name, ["pasadena"], DEARLY);
    expect(await similarBuyers(viewer, maya.profileId)).toHaveLength(4);
  }));

  it("count as shown today, and stop with the day's number, except for those already seen", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const maya = await wants(tx, "Maya Rivera", ["pasadena"], DEARLY);
    const omar = await wants(tx, "Omar Reed", ["pasadena"], DEARLY);
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Omar"]);
    const [today] = await tx.$queryRaw<{ ids: string[] }[]>`SELECT ids FROM public."BuyersShown" WHERE "sellerId" = ${viewer.id}::uuid`;
    expect(today!.ids).toEqual([omar.profileId]);
    await tx.$executeRaw`UPDATE public."BuyersShown" SET ids = ids || ARRAY(SELECT 'other' || n FROM generate_series(2, ${SHOWN_A_DAY}::integer) n) WHERE "sellerId" = ${viewer.id}::uuid`;
    await wants(tx, "Late Comer", ["pasadena"], DEARLY);
    expect(namesOf(await similarBuyers(viewer, maya.profileId))).toEqual(["Omar"]);
    // An admin sees everybody.
    expect(namesOf(await similarBuyers(await admin(tx), maya.profileId))).toHaveLength(2);
  }));
});

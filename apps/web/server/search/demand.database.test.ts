import { Prisma } from "@liber/db";
import { EMPTY_SEARCH } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { pinsAt } from "../../lib/map-pins";
import { PRICE_STOPS } from "../../lib/price-stops";
import { GUEST_CARDS, SHOWN_A_DAY } from "../../lib/search-answer";
import { buyersByPrice } from "../../lib/search-curve";
import { saveProfile } from "../buyer/change";
import type { Tx } from "../core/db";
import { home, invite, person, sessionUser } from "../test/database";
import { buyerCards } from "./cards";
import { searchDemand } from "./demand";
import { demandSql } from "./demand-query";
import { changeMarks } from "./marks";
import { admin, alone, approvedSeller, DEAR, found, QUIET, search, wants } from "./search.test-helper";

const nothing = { baths: null, beds: null, condition: null, features: [], lotSize: null, price: null, squareFeet: null, type: null, yearBuilt: null };
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const seenToday = async (tx: Tx, sellerId: string) => (await tx.buyersShown.findFirstOrThrow({ orderBy: { day: "desc" }, where: { sellerId } })).ids;

describe("who can be found", () => {
  it("is exactly who is on the list everything else in LiberDoor uses", () => alone(async (tx) => {
    const { id } = await admin(tx);
    const draft = await wants(tx, "Dora Draft", [QUIET], { status: "DRAFT" });
    const paused = await wants(tx, "Paul Paused", [QUIET], { status: "PAUSED" });
    const hidden = await wants(tx, "Hanna Hidden", [QUIET], { hiddenAt: new Date() });
    const suspended = await wants(tx, "Sam Suspended", [QUIET]);
    const roleless = await wants(tx, "Rita Roleless", [QUIET]);
    const elsewhere = await wants(tx, "Vera Vanished", ["avalon"]);
    const listed = await wants(tx, "Lena Listed", ["avalon", QUIET]);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: suspended.userId } });
    await tx.user.update({ data: { roles: ["SELLER"] }, where: { id: roleless.userId } });
    // Whoever has a place left stays on the list, also when it is not the first one.
    await tx.serviceArea.updateMany({ data: { active: false }, where: { slug: "avalon" } });

    const everybody = demandSql({ home: { facts: nothing, id: "search" }, now: new Date(), page: 1, perPage: 100_000, query: EMPTY_SEARCH, sort: "active", viewer: { id, rounded: false }, withCurve: false, withPins: false });
    const [row] = await tx.$queryRaw<{ ids: string[]; view: string[] }[]>(Prisma.sql`SELECT found.ids, ARRAY(SELECT profile_id FROM app_private.listed_buyers) AS view FROM (${everybody}) found`);
    expect([...row!.ids].sort()).toEqual([...row!.view].sort());
    expect(row!.ids).toContain(listed.profileId);
    for (const { profileId } of [draft, paused, hidden, suspended, roleless, elsewhere]) expect(row!.ids).not.toContain(profileId);
  }));

  it("is never oneself, whom one hid, or anybody of a blocked pair", () => alone(async (tx) => {
    const marked = await wants(tx, "Mark Test", [QUIET]);
    const blocked = await wants(tx, "Bea Test", [QUIET]);
    const blocking = await wants(tx, "Ben Test", [QUIET]);
    await wants(tx, "Nora Test", [QUIET]);
    const viewer = await approvedSeller(tx);
    const own = await wants(tx, "Own Profile", [QUIET]);
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: viewer.id } });
    await tx.buyerProfile.update({ data: { userId: viewer.id }, where: { id: own.profileId } });
    const mine = async () => (await found(viewer, `price=${DEAR}`)).fit.sort();
    expect(await mine()).toEqual(["Bea", "Ben", "Mark", "Nora"]);

    await changeMarks(viewer, marked.profileId, { mark: "HIDDEN" });
    await tx.userBlock.create({ data: { blockedUserId: blocked.userId, blockerUserId: viewer.id } });
    await tx.userBlock.create({ data: { blockedUserId: viewer.id, blockerUserId: blocking.userId } });
    expect(await mine()).toEqual(["Nora"]);
    const { all, pins } = await searchDemand(viewer, search(`area=${QUIET}&price=${DEAR}`));
    expect([all, pins!.map(({ count }) => count)]).toEqual([1, [1]]);
    expect((await searchDemand(null, search(`price=${DEAR}`))).all).toBe(5);
  }));
});

describe("previews", () => {
  const six = async (tx: Tx) => {
    const buyers = [];
    for (const [index, name] of ["Given", "Gina", "Greta", "Gus", "Gerd", "Gail"].entries()) {
      buyers.push(await wants(tx, `${name} Surname`, [QUIET], {
        bio: "Call me.", budgetMax: 1_234_567, budgetMin: 987_654, downPayment: 222_222, financing: "CASH", publishedAt: ago(index + 1), timeline: "ASAP",
      }));
    }
    return buyers;
  };

  it("tell a guest how many there are and show four, without anything that leads to a person", () => alone(async (tx) => {
    const buyers = await six(tx);
    const answer = await searchDemand(null, search(`area=${QUIET}&page=2`));
    expect(answer).toMatchObject({ all: 6, cards: null, close: 0, fits: GUEST_CARDS, homeIn: [], page: 1, spent: false, total: 6, viewer: null });
    expect(answer.previews!.map(({ person: { name } }) => name)).toEqual(["Given S.", "Gina S.", "Greta S.", "Gus S."]);
    expect(answer.previews![0]!.wishes).toMatchObject({ budgetMax: 1_250_000, budgetMin: 950_000 });
    const text = JSON.stringify(answer);
    for (const secret of [...buyers.flatMap(({ profileId, userId }) => [profileId, userId]), "Surname", "1234567", "987654", "222222", "CASH", "ASAP", "Call me"]) expect(text).not.toContain(secret);
  }));

  it("are what buyers and sellers without approval get, page by page", () => alone(async (tx) => {
    for (let index = 0; index < 30; index += 1) await wants(tx, "Ann Test", [QUIET]);
    for (const role of ["SELLER", "BUYER"] as const) {
      const viewer = await sessionUser(tx, await person(tx, [role]));
      const one = await searchDemand(viewer, search(`area=${QUIET}`));
      const two = await searchDemand(viewer, search(`area=${QUIET}&page=2`));
      expect([one.cards, one.previews!.length, two.cards, two.previews!.length, two.total, two.viewer]).toEqual([null, 24, null, 6, 30, viewer!.id]);
    }
  }));

  it("do not tell through filters, orders or homes what they do not show", () => alone(async (tx) => {
    await six(tx);
    const rick = await wants(tx, "Rick Richer", [QUIET], { budgetMax: 1_249_999, publishedAt: ago(9) });
    const all = async (address: string) => (await searchDemand(null, search(`area=${QUIET}&${address}`))).all;
    // The exact budget ends at 1,234,567, the shown one at 1,250,000. Rick has no lower end.
    expect([await all("price=1250000"), await all("price=1250001"), await all("price=950000"), await all("price=949999")]).toEqual([7, 0, 7, 1]);
    expect([await all("financing=other"), await all("within=asap"), await all(`home=${rick.profileId}`)]).toEqual([7, 7, 7]);
    // Rick can pay more than the others, but that is not on the cards, so he does not come first.
    const viewer = await sessionUser(tx, await person(tx, ["BUYER"]));
    expect((await found(viewer, `area=${QUIET}&sort=budget`)).fit.at(-1)).toBe("Rick");
  }));
});

describe("cards", () => {
  it("are for approved sellers and admins, with the exact budget and how a home fits", () => alone(async (tx) => {
    const { profileId } = await wants(tx, "Maya Rivera", [QUIET], { bedroomsMin: 3, budgetMax: 1_234_567, financing: "CASH" });
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { city: "San Marino", price: 1_200_000, zip: "91108" });
    for (const [who, address, met] of [[viewer, `home=${homeId}&area=${QUIET}`, ["area", "budget", "type", "beds"]], [await admin(tx), `area=${QUIET}&price=1200000&beds=3`, ["budget", "beds"]]] as const) {
      const { cards, fits, previews, total } = await searchDemand(who, search(address));
      expect([fits, previews, total]).toEqual([1, null, 1]);
      expect(cards![0]).toMatchObject({ financing: "CASH", id: profileId, isNew: true, person: { name: "Maya R." }, wishes: { budgetMax: 1_234_567 } });
      expect(cards![0]!.match!.filter(({ result }) => result === "fits").map(({ key }) => key)).toEqual(met);
    }
    expect((await searchDemand(viewer, search(`area=${QUIET}`))).cards![0]!.match).toBeNull();
  }));

  it("do not compare what somebody switched off, though the home states it", () => alone(async (tx) => {
    await wants(tx, "Maya Rivera", [QUIET], { bedroomsMin: 3, budgetMax: 1_000_000, mustHaves: ["POOL"], niceToHaves: ["YARD"] });
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { city: "San Marino", features: ["POOL"], price: 1_200_000, zip: "91108" });
    const lines = async (address: string) => (await searchDemand(viewer, search(`home=${homeId}${address}`))).cards![0]!.match!.map(({ key }) => key);
    expect(await lines("&price=900000")).toEqual(["area", "budget", "type", "beds", "must", "nice"]);
    expect(await lines("&price=any&beds=any&features=any")).toEqual(["area", "type"]);
  }));

  it("end for a seller who has seen as many buyers as one can in a day, but not those seen already", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    await wants(tx, "Ann Test", [QUIET]);
    expect(await found(viewer, `area=${QUIET}`)).toEqual({ close: [], fit: ["Ann"] });
    await tx.$executeRaw`UPDATE public."BuyersShown" SET ids = ids || ARRAY(SELECT 'other' || n FROM generate_series(2, ${SHOWN_A_DAY}::integer) n) WHERE "sellerId" = ${viewer.id}::uuid`;
    await wants(tx, "Bob Test", [QUIET]);
    const answer = await searchDemand(viewer, search(`area=${QUIET}`));
    expect([answer.cards!.map(({ person: { name } }) => name), answer.spent, answer.total]).toEqual([["Ann T."], true, 2]);
    expect(await searchDemand(await admin(tx), search(`area=${QUIET}`))).toMatchObject({ fits: 2, spent: false });
    // The next day everything is open again.
    await tx.$executeRaw`UPDATE public."BuyersShown" SET day = day - 1 WHERE "sellerId" = ${viewer.id}::uuid`;
    expect((await found(viewer, `area=${QUIET}`)).fit.sort()).toEqual(["Ann", "Bob"]);
  }));

  it("are as many as are left for the day, from the top of the list", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    for (const [hours, name] of ["One", "Two", "Three"].entries()) await wants(tx, `${name} Test`, [QUIET], { publishedAt: ago(hours) });
    await tx.$executeRaw`INSERT INTO public."BuyersShown" ("sellerId", day, ids) VALUES (${viewer.id}::uuid, (now() AT TIME ZONE 'America/Los_Angeles')::date, ARRAY(SELECT 'other' || n FROM generate_series(1, ${SHOWN_A_DAY - 2}::integer) n))`;
    const page = await searchDemand(viewer, search(`area=${QUIET}&sort=new`));
    expect([page.cards!.map(({ person: { name } }) => name), page.spent, page.total]).toEqual([["One T.", "Two T."], true, 3]);
    expect((await seenToday(tx, viewer.id)).length).toBe(SHOWN_A_DAY);
  }));

  it("in the panel of a pin are only those who fit, so nobody else uses up the day", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const { profileId } = await wants(tx, "Fits Test", [QUIET], { bedroomsMin: 3 });
    await wants(tx, "Close Test", [QUIET], { bedroomsMin: 4 });
    const { cards, close, fits } = await searchDemand(viewer, search(`price=${DEAR}&beds=3`), { at: [QUIET] });
    expect([cards!.map(({ id }) => id), close, fits]).toEqual([[profileId], 0, 1]);
    expect(await seenToday(tx, viewer.id)).toEqual([profileId]);
  }));
});

describe.each(["UTC", "America/Los_Angeles"])("with the database in %s time", (zone) => {
  it("every filter finds the buyers who do not mind, and leaves out who does", () => alone(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`);
    const homeTypes = ["HOME", "CONDO", "TOWNHOUSE", "MANUFACTURED", "LAND"] as never;
    const badges = (...some: object[]) => ({ create: some.map((badge) => ({ badgeType: "PRE_APPROVED", issuedAt: new Date(), ...badge })) }) as never;
    await wants(tx, "Ann Cash", [QUIET], { badges: badges({ expiresAt: ago(-1) }, { badgeType: "VERIFIED_FUNDS" }), bedroomsMin: 2, budgetMax: 900_000, financing: "CASH", homeTypes: ["CONDO"], timeline: "ASAP" });
    await wants(tx, "Ben Loan", [QUIET], {
      badges: badges({}), bathroomsMin: 3, bedroomsMin: 4, budgetMax: 1_500_000, budgetMin: 1_000_000, conditions: ["MOVE_IN_READY"], financing: "CONVENTIONAL", homeTypes: ["HOME"], lotSizeMin: 5_000,
      mustHaves: ["POOL"], squareFeetMin: 2_000, timeline: "THREE_MONTHS", yearBuiltMin: 2000,
    });
    await wants(tx, "Cleo Flex", [QUIET], { badges: badges({ expiresAt: ago(1) }), budgetMax: 2_000_000, financing: "OTHER", homeTypes, timeline: "FLEXIBLE" });
    await wants(tx, "Dan Open", ["91108"], { badges: badges({ isTest: true }), budgetMax: 700_000, homeTypes });
    const viewer = await approvedSeller(tx);

    const wanted: Record<string, string> = {
      "": "ABCD", "badges=pre-approved": "AB", "badges=pre-approved,verified-funds": "A", "baths=2": "ACD", "baths=3": "ABCD", "beds=2": "ACD", "beds=4": "ABCD", "beds=4&type=home&features=pool&price=1200000": "BC",
      "condition=fixer": "ACD", "condition=move-in-ready": "ABCD", "features=garage": "ACD", "features=pool": "ABCD", "financing=cash": "A", "financing=cash,other": "AC", "lot=4000": "ACD", "lot=5000": "ABCD",
      "price=1000000": "BC", "price=700000": "ACD", "price=950000": "C", "sqft=1500": "ACD", "sqft=2000": "ABCD", "type=condo": "ACD", "type=home": "BCD", "type=land&beds=0": "CD",
      "within=asap": "AC", "within=three-months": "ABC", "within=year": "ABC", "year=1990": "ACD", "year=2000": "ABCD",
    };
    const got: Record<string, string> = {};
    for (const address of Object.keys(wanted)) got[address] = (await found(viewer, `area=${QUIET}&${address}`)).fit.map((name) => name[0]).sort().join("");
    expect(got).toEqual(wanted);
  }));

  it("the newest come first by the hour, the most recently active by the day in Los Angeles, and what changed since then is found by the hour", () => alone(async (tx) => {
    const [{ midnight }] = await tx.$queryRaw<[{ midnight: Date }]>`SELECT date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles' AS midnight`;
    await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`);
    // Two minutes apart on two days, and almost a day apart on one.
    for (const [name, published, minutes] of [["Today", 72, 1], ["Late", 24, -1], ["Early", 48, -22 * 60]] as const) {
      await wants(tx, `${name} Test`, [QUIET], { criteriaChangedAt: ago(published), lastRefreshedAt: new Date(midnight.getTime() + minutes * 60_000), publishedAt: ago(published) });
    }
    const viewer = await approvedSeller(tx);
    expect((await found(viewer, `area=${QUIET}&sort=new`)).fit).toEqual(["Late", "Early", "Today"]);
    expect((await found(viewer, `area=${QUIET}&sort=active`)).fit).toEqual(["Today", "Late", "Early"]);
    const since = async (hours: number, only?: "new") => {
      const [row] = await tx.$queryRaw<{ all: number; fresh: number }[]>(demandSql({
        at: [QUIET], home: { facts: nothing, id: "search" }, now: new Date(), only, page: 1, query: EMPTY_SEARCH, since: ago(hours), sort: "new", viewer: { id: viewer.id, rounded: false }, withCurve: false, withPins: false,
      }));
      return [row!.all, row!.fresh];
    };
    expect([await since(1), await since(25), await since(49), await since(73)]).toEqual([[3, 0], [3, 1], [3, 2], [3, 3]]);
    expect([await since(1, "new"), await since(25, "new"), await since(73, "new")]).toEqual([[0, 0], [1, 1], [3, 3]]);
  }));
});

describe("places", () => {
  it("that were asked for come first on a card, then those the home lies in", () => alone(async (tx) => {
    await wants(tx, "Ann Test", ["avalon", "pasadena", "91108", QUIET]);
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { city: "San Marino", price: DEAR, zip: "91108" });
    const order = async (who: typeof viewer | null, address: string, at?: string[]) => {
      const { cards, previews } = await searchDemand(who, search(`price=${DEAR}${address}`), { at });
      return (cards ?? previews!)[0]!.wishes.areas.map(({ slug }) => slug);
    };
    const asked = ["avalon", "pasadena", "91108", QUIET];
    for (const who of [viewer, null]) {
      expect(await order(who, "")).toEqual(asked);
      expect(await order(who, `&area=${QUIET}`)).toEqual([QUIET, "91108", "avalon", "pasadena"]);
      expect(await order(who, "&map=-118.13,34.11,-118.09,34.13")).toEqual(["91108", QUIET, "avalon", "pasadena"]);
    }
    expect(await order(viewer, `&home=${homeId}`)).toEqual(["91108", QUIET, "avalon", "pasadena"]);
    expect(await order(viewer, `&home=${homeId}&area=pasadena`)).toEqual(["pasadena", "91108", QUIET, "avalon"]);
    expect(await order(viewer, `&home=${homeId}`, ["pasadena"])).toEqual(["pasadena", "91108", QUIET, "avalon"]);
    // The regions around it as well.
    const { homeIn } = await searchDemand(viewer, search(`home=${homeId}`));
    expect(homeIn).toEqual(expect.arrayContaining(["91108", QUIET, "san-gabriel-valley"]));
    expect(homeIn).not.toContain("pasadena");
  }));

  it("find who wants the city by its ZIP code, the city by its neighborhood, and the other way round", () => alone(async (tx) => {
    for (const [name, place] of Object.entries({ City: QUIET, Next: "pasadena", Part: "venice", Town: "los-angeles", Zip: "91108" })) await wants(tx, `${name} Test`, [place]);
    const viewer = await approvedSeller(tx);
    const fit = async (area: string) => (await found(viewer, `area=${area}&price=${DEAR}`)).fit.sort();
    expect([await fit(QUIET), await fit("91108"), await fit("pasadena"), await fit("venice"), await fit("los-angeles")]).toEqual([["City", "Zip"], ["City", "Zip"], ["Next"], ["Part", "Town"], ["Part", "Town"]]);
  }));

  it("that do not exist, and homes of somebody else, are said and never guessed", () => alone(async (tx) => {
    await wants(tx, "Ann Test", [QUIET]);
    const [viewer, other] = [await approvedSeller(tx), await approvedSeller(tx)];
    const theirs = await home(tx, other.id, { price: 1 });
    const answer = await searchDemand(viewer, search(`area=atlantis&home=${theirs}&price=${DEAR}`));
    expect(answer).toMatchObject({ all: 1, gone: ["area", "home"] });
    expect(answer.cards![0]!.match!.filter(({ result }) => result !== "unknown").map(({ key }) => key)).toEqual(["budget"]);
  }));

  it("in view are those whose pin lies there, and the one the whole view lies in", () => alone(async (tx) => {
    await wants(tx, "Here Test", [QUIET]);
    await wants(tx, "There Test", ["avalon"]);
    const viewer = await approvedSeller(tx);
    const look = async (address: string) => {
      const { all, cards, pins, total } = await searchDemand(viewer, search(`price=${DEAR}${address}`));
      return { all, names: cards!.map(({ person: { name } }) => name.split(" ")[0]).sort().join(), pins: pins!.length, total };
    };
    const county = { all: 2, names: "Here,There", pins: 2, total: 2 };
    expect(await look("")).toEqual(county);
    // Around the pin, a corner of the town without it, the sea, and the whole county.
    expect(await look("&map=-118.13,34.11,-118.09,34.13")).toEqual({ ...county, names: "Here", total: 1 });
    expect(await look("&map=-118.104,34.124,-118.1,34.128")).toEqual({ ...county, names: "Here", total: 1 });
    expect(await look("&map=-118.9,33.7,-118.7,33.8")).toEqual({ ...county, names: "", total: 0 });
    expect(await look("&map=-119,33.3,-117.6,34.9")).toEqual(county);
    // In a chosen place the pins stay, and only the list follows it.
    expect(await look(`&area=${QUIET}`)).toEqual({ all: 1, names: "Here", pins: 2, total: 1 });
    expect(await look(`&area=${QUIET}&map=-118.4,33.2,-118.2,33.5`)).toEqual({ all: 1, names: "", pins: 2, total: 0 });
  }));

  it("of one pin list who wants exactly them, wherever the map is", () => alone(async (tx) => {
    await wants(tx, "Both Test", [QUIET, "91108"]);
    await wants(tx, "Zip Test", ["91108"]);
    await wants(tx, "Far Test", ["avalon", QUIET]);
    const viewer = await approvedSeller(tx);
    const query = search(`price=${DEAR}&area=avalon&map=-118.9,33.7,-118.7,33.8`);
    const at = async (...places: string[]) => {
      const { cards, curve, pins, total } = await searchDemand(viewer, query, { at: places });
      return [cards!.map(({ person: { name } }) => name.split(" ")[0]).sort().join(), curve, pins, total];
    };
    expect(await at(QUIET)).toEqual(["Both,Far", null, null, 2]);
    expect(await at(QUIET, "91108")).toEqual(["Both,Far,Zip", null, null, 3]);
    // Both share one middle, so there is one pin, and the town gives it its name.
    const { pins } = await searchDemand(viewer, query);
    expect(pinsAt(pins!, 12).map(({ areas, count }) => [areas, count]).sort((a, b) => Number(b[1]) - Number(a[1]))).toEqual([[[QUIET, "91108"], 3], [["avalon"], 1]]);
    expect((await searchDemand(viewer, query, { withPins: false })).pins).toBeNull();
  }));
});

describe("the list", () => {
  it("shows everybody once, page after page, and the last page instead of one that does not exist", () => alone(async (tx) => {
    for (let index = 0; index < 27; index += 1) await wants(tx, "Ann Test", [QUIET], { bedroomsMin: index < 25 ? 3 : 4 });
    const viewer = await approvedSeller(tx);
    const page = (number: number) => searchDemand(viewer, search(`area=${QUIET}&price=${DEAR}&beds=3&page=${number}`));
    const [one, two, far] = [await page(1), await page(2), await page(99)];
    expect([one, two, far].map((answer) => [answer.page, answer.cards!.length, answer.fits, answer.total, answer.close])).toEqual([[1, 24, 24, 25, 2], [2, 3, 1, 25, 2], [2, 3, 1, 25, 2]]);
    expect(new Set([...one.cards!, ...two.cards!].map(({ id }) => id)).size).toBe(27);
    expect(two.cards!.slice(1).every(({ match }) => match!.some(({ key, result }) => key === "beds" && result === "misses"))).toBe(true);
  }));

  it("loses and repeats nobody when buyers come online while somebody reads it", () => alone(async (tx) => {
    const buyers = [];
    for (let index = 0; index < 30; index += 1) buyers.push(await wants(tx, "Ann Test", [QUIET]));
    const viewer = await approvedSeller(tx);
    for (const sort of ["active", "best", "budget"]) {
      const page = async (number: number) => (await searchDemand(viewer, search(`area=${QUIET}&price=${DEAR}&sort=${sort}&page=${number}`))).cards!.map(({ id }) => id);
      const one = await page(1);
      const later = buyers.filter(({ profileId }) => !one.includes(profileId)).slice(0, 3);
      expect(later).toHaveLength(3);
      await tx.user.updateMany({ data: { lastActiveAt: new Date() }, where: { id: { in: later.map(({ userId }) => userId) } } });
      expect(new Set([...one, ...await page(2)]).size).toBe(30);
    }
  }));

  it("puts close matches in the order of how much they miss, and another place last", () => alone(async (tx) => {
    await wants(tx, "Far Test", ["pasadena"], { bedroomsMin: 3 });
    await wants(tx, "Ten Test", [QUIET], { bedroomsMin: 3, budgetMax: DEAR / 1.09 });
    await wants(tx, "One Test", [QUIET], { bedroomsMin: 3, budgetMax: DEAR / 1.01 });
    await wants(tx, "Bed Test", [QUIET], { bedroomsMin: 4 });
    await wants(tx, "Fits Test", [QUIET]);
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { bedrooms: 3, city: "San Marino", price: DEAR, zip: "91108" });
    expect(await found(viewer, `home=${homeId}`)).toEqual({ close: ["Bed", "One", "Ten", "Far"], fit: ["Fits"] });
  }));

  it("knows a badge only up to the price its paper is enough for: in the filter, its number, the order and on the cards", () => alone(async (tx) => {
    const badges = (coversBudget: number | null) => ({ create: [{ badgeType: "PRE_APPROVED", coversBudget, issuedAt: new Date() }, { badgeType: "VERIFIED_IDENTITY", issuedAt: new Date() }] }) as never;
    const { userId } = await wants(tx, "Ann Short", [QUIET], { badges: badges(500_000), budgetMax: 900_000, publishedAt: ago(1) });
    await wants(tx, "Ben Enough", [QUIET], { badges: badges(900_000), budgetMax: 900_000, publishedAt: ago(2) });
    await wants(tx, "Cat Before", [QUIET], { badges: badges(null), budgetMax: 900_000, publishedAt: ago(3) });
    const viewer = await approvedSeller(tx);
    const filter = `area=${QUIET}&badges=pre-approved`;
    expect((await found(viewer, filter)).fit.sort()).toEqual(["Ben", "Cat"]);
    expect((await found(viewer, `area=${QUIET}&badges=pre-approved,verified-identity`)).fit.sort()).toEqual(["Ben", "Cat"]);
    const page = await searchDemand(viewer, search(`area=${QUIET}`));
    expect(JSON.stringify(page)).not.toMatch(/covers|500000|500_000/i);
    // A lower budget brings it back.
    await saveProfile(userId, "money", { budgetMax: 500_000 });
    expect((await found(viewer, filter)).fit.sort()).toEqual(["Ann", "Ben", "Cat"]);
  }));

  it("puts first who asks for the most and gets it, then the extras, the badges and the latest day", () => alone(async (tx) => {
    const badges = { create: [{ badgeType: "PRE_APPROVED", issuedAt: new Date() }] } as never;
    await wants(tx, "Eve Test", [QUIET], { lastRefreshedAt: ago(30) });
    await wants(tx, "Dan Test", [QUIET], { publishedAt: ago(90) });
    await wants(tx, "Cat Test", [QUIET], { badges, lastRefreshedAt: ago(60) });
    await wants(tx, "Bob Test", [QUIET], { lastRefreshedAt: ago(90), niceToHaves: ["GARAGE"] });
    await wants(tx, "Ann Test", [QUIET], { bedroomsMin: 2, lastRefreshedAt: ago(120) });
    await wants(tx, "Zoe Test", [QUIET], { badges, bedroomsMin: 4, budgetMax: 50_000_000, niceToHaves: ["GARAGE"] });
    const viewer = await approvedSeller(tx);
    expect(await found(viewer, `area=${QUIET}&price=${DEAR}&beds=3&features=garage`)).toEqual({ close: ["Zoe"], fit: ["Ann", "Bob", "Cat", "Dan", "Eve"] });
    expect((await found(viewer, `area=${QUIET}&sort=budget`)).fit.slice(0, 3)).toEqual(["Zoe", "Dan", "Eve"]);
  }));

  it("puts who names the place before who names a larger one around it, when the best or the most active come first", () => alone(async (tx) => {
    await wants(tx, "Town Test", [QUIET], { lastRefreshedAt: ago(90), publishedAt: ago(90) });
    await wants(tx, "Zip Test", ["91108"], { lastRefreshedAt: ago(60), publishedAt: ago(60) });
    await wants(tx, "Valley Test", ["san-gabriel-valley"], { lastRefreshedAt: ago(1), publishedAt: ago(1) });
    const viewer = await approvedSeller(tx);
    for (const address of ["", `price=${DEAR}`, "sort=active"]) expect((await found(viewer, `area=${QUIET}&${address}`)).fit).toEqual(["Zip", "Town", "Valley"]);
    expect((await found(viewer, `area=${QUIET}&sort=new`)).fit[0]).toBe("Valley");
    expect((await found(viewer, `area=san-gabriel-valley&price=${DEAR}&sort=active`)).fit[0]).toBe("Valley");
  }));

  it("goes on with who else wants the place when nobody fits, the least far off first", () => alone(async (tx) => {
    await wants(tx, "Close Test", [QUIET], { bedroomsMin: 4 });
    await wants(tx, "Less Test", [QUIET], { budgetMax: DEAR / 2 });
    await wants(tx, "Two Test", [QUIET], { bedroomsMin: 4, homeTypes: ["CONDO"] });
    await wants(tx, "Rooms Test", [QUIET], { bedroomsMin: 7 });
    await wants(tx, "Elsewhere Test", ["avalon"], { bedroomsMin: 7 });
    const viewer = await approvedSeller(tx);
    const homeId = await home(tx, viewer.id, { bedrooms: 3, city: "San Marino", price: DEAR, zip: "91108" });
    const [close, others] = [["Close"], ["Rooms", "Two", "Less"]];
    expect(await found(viewer, `area=${QUIET}&price=${DEAR}&beds=3&type=home`)).toEqual({ close, fit: [], others });
    const { others: around = [], ...rest } = await found(viewer, `home=${homeId}`);
    expect([rest, around.slice(0, 3)]).toEqual([{ close, fit: [] }, others]);
    expect(around).not.toContain("Elsewhere");
    // Not without a place, not in the panel of a pin, not for somebody the filters about buyers leave out, and nobody at all once one buyer fits.
    expect(await found(viewer, `price=${DEAR}&beds=3&type=home`)).not.toHaveProperty("others");
    expect((await searchDemand(viewer, search(`price=${DEAR}&beds=3&type=home`), { at: [QUIET] })).others).toBe(0);
    expect(await found(viewer, `area=${QUIET}&price=${DEAR}&beds=3&type=home&financing=other`)).toEqual({ close: [], fit: [] });
    // A guest gets as many cards as always.
    for (const name of ["Rooms", "Rooms"]) await wants(tx, `${name} Test`, [QUIET], { bedroomsMin: 7 });
    expect((await searchDemand(null, search(`area=${QUIET}&price=${DEAR}&beds=3&type=home`))).previews).toHaveLength(GUEST_CARDS);
    await wants(tx, "Fits Test", [QUIET]);
    expect(await found(viewer, `area=${QUIET}&price=${DEAR}&beds=3&type=home`)).toEqual({ close, fit: ["Fits"] });
  }));

  it("says which filter keeps the most buyers away when nobody fits", () => alone(async (tx) => {
    for (const name of ["Ann", "Bob"]) await wants(tx, `${name} Test`, [QUIET], { bedroomsMin: 5 });
    await wants(tx, "Cat Test", [QUIET], { homeTypes: ["CONDO"] });
    await wants(tx, "Dan Test", [QUIET], { bedroomsMin: 5, homeTypes: ["CONDO"] });
    const viewer = await approvedSeller(tx);
    const advice = async (address: string) => (await searchDemand(viewer, search(`area=${QUIET}&price=${DEAR}&${address}`))).advice;
    expect([await advice("beds=3&type=home"), await advice("beds=3&type=home&financing=cash"), await advice("type=condo")]).toEqual([{ drop: "beds", more: 2 }, null, null]);
    // Of the price it says what they can pay: what the cards show, so in steps for whoever only sees previews.
    const price = async (who: typeof viewer | null, amount: number) => (await searchDemand(who, search(`area=${QUIET}&price=${amount}`))).advice;
    expect([await price(viewer, 50_000_000), await price(viewer, 1_000)]).toEqual([{ drop: "price", more: 4, upTo: 40_000_000 }, null]);
    for (const [name, budgetMin, budgetMax] of [["Eve", 45_010_000, 60_000_000], ["Fay", 47_000_000, 60_010_000]] as const) await wants(tx, `${name} Test`, [QUIET], { budgetMax, budgetMin });
    expect([await price(viewer, 42_000_000), await price(viewer, 70_000_000), await price(null, 70_000_000)])
      .toEqual([{ drop: "price", more: 6 }, { drop: "price", more: 6, upTo: 60_010_000 }, { drop: "price", more: 6, upTo: 60_050_000 }]);
    await tx.buyerProfile.updateMany({ data: { status: "PAUSED" }, where: { budgetMin: null, budgetMax: 40_000_000 } });
    expect(await price(viewer, 42_000_000)).toEqual({ drop: "price", from: 45_010_000, more: 2 });
    await tx.buyerProfile.updateMany({ data: { status: "ACTIVE" }, where: { budgetMin: null, budgetMax: 40_000_000 } });
    await tx.buyerProfile.updateMany({ data: { status: "PAUSED" }, where: { budgetMax: { gte: 60_000_000 } } });
    // Land has no bedrooms, so they count neither before nor after the type goes.
    const land = `area=${QUIET}&price=${DEAR}&type=land&beds=3`;
    expect([await advice("type=land&beds=3"), (await searchDemand(viewer, { ...search(land), type: null })).total]).toEqual([{ drop: "type", more: 4 }, 4]);
  }));

  it("says what those who fit are like together, but not of so few that it would tell something about one", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const crowd = async (who: typeof viewer | null) => (await searchDemand(who, search(`area=${QUIET}&price=${DEAR}`))).crowd;
    for (const [budgetMax, timeline, hours] of [[40_010_000, "ASAP", 1], [41_000_000, "FLEXIBLE", 1], [42_000_000, "YEAR", 200], [43_000_000, "THREE_MONTHS", 200]] as const) {
      await wants(tx, "Ann Test", [QUIET], { budgetMax, publishedAt: ago(hours), timeline });
    }
    await wants(tx, "Too Small", [QUIET], { bedroomsMin: 9, budgetMax: 1_000_000 });
    expect(await crowd(viewer)).toBeNull();
    await wants(tx, "Eve Test", [QUIET], { budgetMax: 41_010_000, publishedAt: ago(200), timeline: "SIX_MONTHS" });
    expect(await crowd(viewer)).toEqual({ budget: 41_010_000, fresh: 2, soon: 3 });
    expect(await crowd(null)).toEqual({ budget: 41_050_000, fresh: 2, soon: null });
  }));

  it("agrees with the curve in the price filter at every stop", () => alone(async (tx) => {
    for (const [budgetMin, budgetMax] of [[null, 500_000], [400_000, 900_000], [600_000, 1_234_567], [1_000_000, 1_000_000], [null, 40_000_000]] as const) await wants(tx, "Ann Test", [QUIET], { budgetMax, budgetMin });
    for (const viewer of [await approvedSeller(tx), await sessionUser(tx, await person(tx, ["SELLER"]))]) {
      const buyers = buyersByPrice((await searchDemand(viewer, search(`area=${QUIET}&price=700000`))).curve!);
      for (const price of [50_000, 400_000, 500_000, 550_000, 900_000, 950_000, 1_000_000, 1_200_000, 1_300_000, 10_000_000]) {
        expect([price, buyers[PRICE_STOPS.indexOf(price)]]).toEqual([price, (await searchDemand(viewer, search(`area=${QUIET}&price=${price}`))).all]);
      }
    }
  }));
});

describe("a search with a home", () => {
  it("leaves out whom the seller has invited, for this home or without one at all, however that went", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const facts = { city: "San Marino", price: DEAR, zip: "91108" };
    const [first, second] = [await home(tx, viewer.id, facts), await home(tx, viewer.id, facts)];
    const [asked, elsewhere] = [await wants(tx, "Asked Test", [QUIET]), await wants(tx, "Elsewhere Test", [QUIET])];
    await wants(tx, "New Test", [QUIET]);
    const { inviteId } = await invite(tx, { profileId: asked.profileId, propertyId: first, sellerId: viewer.id });
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${inviteId}`;
    await invite(tx, { profileId: elsewhere.profileId, propertyId: second, sellerId: viewer.id });
    const fit = async (address: string) => (await found(viewer, address)).fit.sort();
    expect(await fit(`home=${first}`)).toEqual(["Asked", "Elsewhere", "New"]);
    expect(await fit(`home=${first}&invited=no`)).toEqual(["Elsewhere", "New"]);
    expect(await fit(`price=${DEAR}&invited=no`)).toEqual(["New"]);
    expect((await found(await approvedSeller(tx), `price=${DEAR}&invited=no`)).fit).toHaveLength(3);
    // At another address it is another home, to which nobody was invited.
    await tx.sellerProperty.update({ data: { addressLine1: "9 Another Street" }, where: { id: first } });
    expect(await fit(`home=${first}&invited=no`)).toEqual(["Asked", "Elsewhere", "New"]);
  }));

  it("counts whom it was sent to, and puts them last where the best come first", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const facts = { bedrooms: 3, city: "San Marino", price: DEAR, zip: "91108" };
    const [first, second] = [await home(tx, viewer.id, facts), await home(tx, viewer.id, facts)];
    const asked = await wants(tx, "Asked Test", [QUIET], { bedroomsMin: 3 });
    const almost = await wants(tx, "Almost Test", [QUIET], { bedroomsMin: 4 });
    await wants(tx, "New Test", [QUIET]);
    await wants(tx, "Next Test", [QUIET], { bedroomsMin: 4 });
    for (const { profileId } of [asked, almost]) await invite(tx, { profileId, propertyId: first, sellerId: viewer.id });
    const look = async (address: string) => ({ ...await found(viewer, address), invited: (await searchDemand(viewer, search(address))).invited });
    expect(await look(`home=${first}`)).toEqual({ close: ["Next", "Almost"], fit: ["New", "Asked"], invited: 1 });
    expect(await look(`home=${second}`)).toMatchObject({ fit: ["Asked", "New"], invited: 0 });
    expect((await look(`price=${DEAR}&area=${QUIET}`)).invited).toBe(0);
  }));

  it("knows the towns close to it, and calls nobody close who looks elsewhere", () => alone(async (tx) => {
    const ids: Record<string, string> = {};
    for (const [name, places] of Object.entries({ City: [QUIET], Far: ["avalon"], Next: ["pasadena"], Zip: ["avalon", "91108"] })) ids[name] = (await wants(tx, `${name} Test`, places)).profileId;
    const viewer = await approvedSeller(tx);
    const facts = { city: "San Marino", price: DEAR, zip: "91108" };
    for (const homeId of [await home(tx, viewer.id, facts), await home(tx, viewer.id, { ...facts, lat: 34.1212, lng: -118.1102 })]) {
      const { close, fit } = await found(viewer, `home=${homeId}`);
      expect([fit.sort(), close]).toEqual([["City", "Zip"], ["Next"]]);
      // A card tells the town next door from the other end of the county.
      const cards = await buyerCards(viewer.id, [ids.City!, ids.Next!, ids.Far!], { homeId });
      expect(cards.map(({ match }) => match!.map(({ key, near, result }) => (key === "area" ? [result, near] : [])).flat())).toEqual([["fits", undefined], ["misses", true], ["misses", undefined]]);
      // Another price for the same home, and one place more.
      expect(await found(viewer, `home=${homeId}&price=90000000`)).toMatchObject({ close: [], fit: [] });
      expect((await found(viewer, `home=${homeId}&area=avalon`)).fit).toEqual(["Zip"]);
    }
  }));
});

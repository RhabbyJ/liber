import { describe, expect, it } from "vitest";
import type { DealState } from "../../lib/deal-text";
import { matchHome, type Wishes } from "../../lib/match";
import { compareRows, type ComparedBuyer } from "./compare-rows";

const OPEN: Wishes = {
  areas: [], bathroomsMin: null, bedroomsMin: null, budgetMax: null, budgetMin: null, conditions: [], homeTypes: [], lotSizeMax: null, lotSizeMin: null,
  mustHaves: [], niceToHaves: [], squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null,
};
const wanting = (wishes: Partial<Wishes>, rest: Partial<ComparedBuyer> = {}): ComparedBuyer =>
  ({ badges: [], downPayment: null, financing: null, invited: [], match: null, note: null, timeline: null, wishes: { ...OPEN, ...wishes }, ...rest });
/** Buyers with these wishes beside a house with a garage in Burbank. */
const HOME = { baths: 2, beds: 3, condition: null, features: ["GARAGE" as const], lotSize: null, price: 1_000_000, squareFeet: null, type: "HOME" as const, yearBuilt: null };
const besides = (...wishes: Partial<Wishes>[]) =>
  compareRows(wishes.map((some) => wanting(some, { match: matchHome({ ...HOME, inArea: some.areas ? some.areas[0]!.name === "Burbank" : undefined }, { ...OPEN, ...some }) })), { city: "Burbank", id: "oak" });
const row = (rows: ReturnType<typeof compareRows>, key: string) => rows.find((one) => one.key === key);
const [GOOD, BAD, OPEN_YET] = [{ icon: "check" }, { icon: "close" }, { icon: "minus", words: "Not stated" }];

describe("comparing buyers", () => {
  it("shows what at least one of them said, and says what the others left open", () => {
    const rows = compareRows([wanting({ bedroomsMin: 3, budgetMax: 900_000 }), wanting({ budgetMax: 900_000 })]);
    expect(rows.map(({ key }) => key)).toEqual(["budget", "beds"]);
    expect(row(rows, "budget")).toMatchObject({ differs: false });
    expect(row(rows, "beds")).toEqual({ cells: [{ text: "3 or more" }, { text: "Any" }], differs: true, key: "beds", label: "Bedrooms" });
  });

  it("tells budgets apart that round to the same", () => {
    const rows = compareRows([wanting({ budgetMax: 1_255_000 }), wanting({ budgetMax: 1_258_000 })]);
    expect(row(rows, "budget")).toMatchObject({ cells: [{ text: "Up to $1,255,000" }, { text: "Up to $1,258,000" }], differs: true });
  });

  it("does not call two buyers different who both take any home type", () => {
    expect(row(compareRows([wanting({}), wanting({})]), "type")).toBeUndefined();
    expect(row(compareRows([wanting({ homeTypes: ["CONDO"] }), wanting({})]), "type")?.cells.map(({ text }) => text)).toEqual(["Condo", "Any"]);
  });

  it("never lets a test badge pass for a checked one", () => {
    const badge = { expiresAt: null, isTest: false, type: "PRE_APPROVED" } as const;
    const rows = compareRows([wanting({}, { badges: [badge] }), wanting({}, { badges: [{ ...badge, isTest: true }] }), wanting({})]);
    expect(row(rows, "badges")?.cells.map(({ text }) => text)).toEqual(["Pre-approved", "Pre-approved (test)", "Nothing yet"]);
  });

  it("says for every wish how the chosen home does, and nothing where a buyer left it open", () => {
    const rows = besides({ bedroomsMin: 4, squareFeetMin: 1_500 }, { bedroomsMin: 3 });
    expect(row(rows, "beds")).toMatchObject({ cells: [{ mark: BAD }, { mark: GOOD }], measure: "3 beds" });
    expect(row(rows, "size")).toMatchObject({ cells: [{ mark: OPEN_YET }, { text: "Any" }], measure: "Not stated" });
    expect(row(rows, "size")?.cells[1]?.mark).toBeUndefined();
  });

  it("says what is missing, by how much, and where the home is", () => {
    const area = (name: string) => [{ id: name, name, slug: name.toLowerCase() }];
    const rows = besides({ areas: area("Burbank"), budgetMax: 975_000, mustHaves: ["GARAGE", "POOL", "VIEW"] }, { areas: area("Altadena"), budgetMax: 1_100_000, mustHaves: ["GARAGE"] });
    expect(row(rows, "areas")).toMatchObject({ cells: [{ mark: GOOD }, { mark: BAD }], measure: "Burbank" });
    expect(row(rows, "budget")?.cells).toMatchObject([{ mark: BAD, more: "$25,000 over their budget", text: "Up to $975,000" }, { mark: GOOD, more: undefined, text: "Up to $1,100,000" }]);
    expect(row(rows, "must")?.cells).toMatchObject([{ mark: BAD, more: "No pool or view", text: "Garage, pool and view" }, { mark: GOOD, more: undefined, text: "Garage" }]);
  });

  it("has no cross for a home that costs less than a buyer would spend, as on the buyer's page", () => {
    expect(row(besides({ budgetMax: 1_500_000, budgetMin: 1_200_000 }, {}), "budget")?.cells[0]).toEqual({ mark: { icon: "minus", words: "" }, more: "$200,000 under their budget", text: "$1,200,000 to $1,500,000" });
  });

  it("never checks off what is only nice to have, and says which of it is there", () => {
    const cells = row(besides({ niceToHaves: ["GARAGE", "POOL"] }, { niceToHaves: ["POOL"] }, {}), "nice")?.cells;
    expect(cells).toEqual([{ mark: undefined, more: "Has garage", text: "Garage and pool" }, { mark: undefined, more: "No pool", text: "Pool" }, { text: "Nothing" }]);
  });

  it("says who was invited to this home, and who said no", () => {
    const deal = (state: DealState, homeId = "oak") => [{ homeId, homeName: homeId, href: "/messages/c", state }];
    const buyers = [wanting({}, { invited: deal({ at: "2026-12-12T20:00:00Z", kind: "ended", reason: "DECLINED" }) }), wanting({}, { invited: deal({ kind: "open" }, "elm") }), wanting({})];
    expect(row(compareRows(buyers, { city: null, id: "oak" }), "invite")?.cells.map(({ text }) => text)).toEqual(["Declined", "No open invite", "No open invite"]);
    expect(row(compareRows(buyers.slice(1), { city: null, id: "oak" }), "invite")).toBeUndefined();
  });
});

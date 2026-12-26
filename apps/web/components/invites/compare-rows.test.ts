import { describe, expect, it } from "vitest";
import { endTime } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { matchHome, type Wishes } from "../../lib/match";
import type { ComparedInvite } from "../../server/invites/compare";
import { homeRows } from "./compare-rows";

const WISHES: Wishes = {
  areas: [{ id: "p", name: "Pasadena", slug: "pasadena" }], bathroomsMin: null, bedroomsMin: 3, budgetMax: 1_000_000, budgetMin: null, conditions: [], homeTypes: [],
  lotSizeMax: null, lotSizeMin: 5_000, mustHaves: ["GARAGE"], niceToHaves: [], squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null,
};
const invite = (home: Partial<HomeFacts> = {}, { state = { kind: "open" }, wishes = WISHES }: { state?: ComparedInvite["state"]; wishes?: Wishes } = {}): ComparedInvite => {
  const facts: HomeFacts = {
    address: "12 Oak Street", at: null, baths: 2, beds: 3, city: "Pasadena", condition: null, description: null, features: [], hoaMonthly: null, id: "oak", isTest: false, lotSize: null,
    name: "12 Oak Street", parkingSpaces: null, photos: [], price: 950_000, squareFeet: null, state: "CA", stories: null, type: "HOME", yearBuilt: null, zip: "91104", ...home,
  };
  return { chat: null, fit: matchHome({ ...facts, inArea: facts.city === "Pasadena" }, wishes), home: facts, id: facts.id, note: "", person: { code: "A1", color: 1, name: "Nora E." }, state };
};
const row = (rows: ReturnType<typeof homeRows>, key: string) => rows.find((one) => one.key === key);
const [GOOD, BAD] = [{ icon: "check", words: "Fits" }, { icon: "close", words: "Doesn't fit" }];

describe("comparing invited homes", () => {
  it("ends with what the buyer wrote down, once there is something", () => {
    expect(row(homeRows([invite(), invite()]), "note")).toBeUndefined();
    expect(homeRows([{ ...invite(), note: "Noisy street" }, invite()]).at(-1)).toMatchObject({ cells: [{ text: "Noisy street" }, { text: "" }], key: "note", label: "Your note" });
  });

  it("begins with how long there is to reply, and to whom", () => {
    const replyBy = "2026-12-26T19:00:00.000Z";
    const waiting = { kind: "waiting", replyBy, seen: false } as ComparedInvite["state"];
    expect(homeRows([invite({}, { state: waiting }), invite(), invite({}, { state: { kind: "hold" } })])[0]).toMatchObject({
      cells: [{ more: "From Nora E.", text: `Reply by ${endTime(replyBy)}` }, { text: "In contact" }, { text: "On hold" }], key: "invite",
    });
  });

  it("measures every home by what the buyer wants, and says by how much a price misses", () => {
    const rows = homeRows([invite({ beds: 2, features: ["YARD"], price: 1_025_000 }), invite({ city: "Burbank", features: ["GARAGE"] })]);
    expect(row(rows, "price")).toMatchObject({ cells: [{ mark: BAD, more: "$25,000 over your budget", text: "$1,025,000" }, { mark: GOOD, text: "$950,000" }], differs: true, measure: "Up to $1,000,000" });
    expect(row(rows, "price")?.cells[1]?.more).toBeUndefined();
    expect(row(rows, "beds")).toMatchObject({ cells: [{ mark: BAD, text: "2" }, { mark: GOOD, text: "3" }], measure: "3 or more" });
    expect(row(rows, "must")).toMatchObject({ cells: [{ mark: BAD, text: "No garage" }, { mark: GOOD, text: "Has it" }], measure: "Garage" });
    expect(row(rows, "features")?.cells.map(({ text }) => text)).toEqual(["Yard", "Garage"]);
    // Where they look can be a long list, and they know it.
    expect(row(rows, "place")).toEqual({ cells: [{ mark: GOOD, text: "Pasadena, CA 91104" }, { mark: BAD, text: "Burbank, CA 91104" }], differs: true, key: "place", label: "Place" });
  });

  it("asks for what nobody stated only when the buyer wants to know", () => {
    const rows = homeRows([invite(), invite()]);
    expect(row(rows, "lot")).toMatchObject({ cells: [{ mark: { icon: "minus", words: "" }, text: "Not stated" }, { text: "Not stated" }], differs: false, measure: "5,000 sqft or more" });
    for (const key of ["size", "year", "stories", "hoa", "features"]) expect(row(rows, key)).toBeUndefined();
    expect(row(homeRows([invite({ yearBuilt: 1984 }), invite()]), "year")?.cells).toEqual([{ text: "1984" }, { text: "Not stated" }]);
  });

  it("never blames a condo for having no lot, or land for having no rooms", () => {
    const rows = homeRows([invite({ type: "CONDO" }), invite({ baths: null, beds: null, lotSize: 6_000, type: "LAND" })]);
    expect(row(rows, "lot")?.cells).toEqual([{ text: "Doesn't apply" }, { mark: GOOD, text: "6,000 sqft" }]);
    expect(row(rows, "beds")?.cells).toEqual([{ mark: GOOD, text: "3" }, { text: "Doesn't apply" }]);
    expect(row(rows, "must")?.cells[1]).toEqual({ text: "Doesn't apply" });
  });
});

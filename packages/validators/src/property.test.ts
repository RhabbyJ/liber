import { describe, expect, it } from "vitest";
import { homeDescription, homeDetails, homePrice, homeTextProblem, lotAsTyped, newAddress, newHome, photoCaption, readLot, splitUnit, unitText } from "./property";

/** The first message of each field: the one a form shows. */
const messages = (result: { error?: { issues: { message: string; path: PropertyKey[] }[] } }) =>
  Object.fromEntries((result.error?.issues ?? []).map(({ message, path }) => [path.join("."), message] as const).reverse());

describe("an address", () => {
  const add = (fields: Record<string, string>) => newHome.safeParse({ street: "1200 Oak St", type: "HOME", zip: "91104", ...fields });

  it("puts the unit in its own place, however it was typed", () => {
    expect(["4b", "#4B", "unit 4b", "Apt. #4b", "ste 200", "Penthouse", "PH 2", "B", "sp 12", "Trlr #5"].map(unitText)).toEqual([
      "Unit 4B", "Unit 4B", "Unit 4B", "Apt 4B", "Suite 200", "Penthouse", "PH 2", "Unit B", "Space 12", "Trailer 5",
    ]);
    expect(splitUnit("1200 Oak St #4", null)).toEqual({ street: "1200 Oak St", unit: "Unit 4" });
    expect(splitUnit("1200 Oak St, Apt 4b", null)).toEqual({ street: "1200 Oak St", unit: "Apt 4B" });
    expect(splitUnit("24303 Woolsey Canyon Rd Lot 12", null)).toEqual({ street: "24303 Woolsey Canyon Rd", unit: "Lot 12" });
    expect(splitUnit("1200 Oak St #4", "unit 4")).toEqual({ street: "1200 Oak St", unit: "Unit 4" });
    // Two different units: nobody can say which one is meant, so both stay visible.
    expect(splitUnit("1200 Oak St #4", "7")).toEqual({ street: "1200 Oak St #4", unit: "Unit 7" });
    expect(splitUnit("245 N Avenue 64", null)).toEqual({ street: "245 N Avenue 64", unit: null });
    expect(["1 Space Rd", "1 Space Rd #4"].map((street) => splitUnit(street, null))).toEqual([{ street: "1 Space Rd", unit: null }, { street: "1 Space Rd", unit: "Unit 4" }]);
  });

  it("starts with a number and has a ZIP code", () => {
    expect(add({ zip: " 91104-1234 " }).data).toMatchObject({ city: null, street: "1200 Oak St", unit: null, zip: "91104" });
    for (const street of ["0 Avenue D", "12 1/2 Main St", "77B Ocean Ave"]) expect(add({ street }).success).toBe(true);
    expect(add({ street: "1234½ Oak St" }).data?.street).toBe("1234 1/2 Oak St");
    for (const street of ["abc", "Oak St", "1200", "1200 5"]) expect(messages(add({ street }))).toEqual({ street: "Start with the house number, like 1200 Oak St." });
    expect(messages(add({ street: " ", type: "", zip: "911" }))).toEqual({ street: "Enter the street address.", type: "Choose the type of home.", zip: "Enter a ZIP code with 5 digits." });
    expect(messages(add({ city: "#8" }))).toEqual({ city: "Enter the city." });
  });

  it("is only written right, unless somebody says that it is another home", () => {
    const move = (other?: string) => newAddress.parse({ homeId: "h1", other, street: "1200 Oak St", version: 1, zip: "91104" }).other;
    expect([undefined, "", "no", "yes"].map(move)).toEqual([false, false, false, true]);
  });
});

describe("the details", () => {
  const read = (fields: Record<string, unknown>) => homeDetails.safeParse({ homeId: "h1", propertyType: "HOME", version: "1", ...fields });

  it("understands what people type, and blank means gone", () => {
    expect(read({ bathrooms: "2.5", bedrooms: "0", hoaMonthly: "$350", lotSize: "0.25 acres", lotUnit: "sqft", parkingSpaces: "0", squareFeet: "1,850", yearBuilt: "1954" }).data).toEqual({
      bathrooms: 2.5, bedrooms: 0, condition: null, features: [], hoaMonthly: 350, homeId: "h1", lotSize: 10_890, parkingSpaces: 0, propertyType: "HOME",
      squareFeet: 1_850, stories: null, version: 1, was: {}, yearBuilt: 1954,
    });
    expect(read({ lotSize: "2", lotUnit: "acres" }).data).toMatchObject({ lotSize: 87_120 });
    expect(read({ lotSize: "7,500 sq ft", lotUnit: "acres" }).data).toMatchObject({ lotSize: 7_500 });
    expect(read({ lotSize: "", squareFeet: "0" }).data).toMatchObject({ lotSize: null, squareFeet: null });
  });

  it("says next to the field what is wrong", () => {
    const next = new Date().getFullYear() + 1; // still being built
    expect(read({ yearBuilt: String(next) }).data).toMatchObject({ yearBuilt: next });
    // All at once, the lot too, although it is made of two boxes.
    expect(messages(read({ bathrooms: "2.3", lotSize: "big", squareFeet: "18", yearBuilt: String(next + 1) }))).toEqual({
      bathrooms: "Use whole or half baths, like 2.5.", lotSize: "Enter a number, like 7,500.", squareFeet: "Enter the full size, like 1,850.", yearBuilt: `Enter ${next} or less.`,
    });
    expect(messages(read({ lotSize: "0", lotUnit: "acres" }))).toEqual({ lotSize: "Enter a number, like 0.25." });
    expect(messages(read({ lotSize: "9000", lotUnit: "acres" }))).toEqual({ lotSize: "This lot is too large. Check the unit." });
    // Meant as acres, with the unit beside it still on square feet.
    for (const lotSize of ["5", "99"]) expect(messages(read({ lotSize, lotUnit: "sqft" }))).toEqual({ lotSize: "This lot is too small. Check the unit." });
    expect([read({ lotSize: "100", lotUnit: "sqft" }).data!.lotSize, read({ lotSize: "5", lotUnit: "acres" }).data!.lotSize]).toEqual([100, 217_800]);
  });

  it("come with what their boxes were filled with, or count as changed", () => {
    const was = [["propertyType", "HOME"], ["bedrooms", "3"], ["squareFeet", "1"], ["lotSize", "0.25"], ["lotUnit", "acres"], ["features", "POOL"], ["features", "YARD"]];
    // One that could not be saved today counts as changed, and what was not there was empty.
    expect(read({ was: JSON.stringify(was) }).data?.was).toEqual({
      bathrooms: null, bedrooms: 3, condition: null, features: ["YARD", "POOL"], hoaMonthly: null, lotSize: 10_890, parkingSpaces: null, propertyType: "HOME", stories: null, yearBuilt: null,
    });
    for (const nothing of ["", "null", "[", "7", '{"bedrooms":3}', '[["bedrooms",3]]', undefined]) expect(read({ was: nothing }).data?.was).toEqual({});
  });

  it("keeps nothing that this type of home does not have", () => {
    const typed = { bathrooms: "2", bedrooms: "3", condition: "FIXER", features: ["POOL"], lotSize: "7,500", squareFeet: "1,850", stories: "1", yearBuilt: "1954" };
    expect(read({ ...typed, propertyType: "LAND" }).data).toMatchObject({ bathrooms: null, bedrooms: null, condition: null, features: [], lotSize: 7_500, squareFeet: null, stories: null, yearBuilt: null });
    expect(read({ ...typed, propertyType: "CONDO" }).data).toMatchObject({ bedrooms: 3, features: ["POOL"], lotSize: null });
  });

  it("reads a lot the way people write it", () => {
    for (const [text, feet] of [
      ["7,500", 7_500], ["7500 sq ft", 7_500], ["7 500", 7_500], ["0.25 acre", 10_890], ["1/4 acre", 10_890], ["1 1/2 ac.", 65_340], [".5 acres", 21_780],
      ["1.5", 65_340], ["2", 87_120], ["1/3", 14_520], ["90 sf", 90], ["", null], ["  ", null],
    ] as const) expect(readLot(text), text).toBe(feet);
    for (const text of ["big", "1/0", "7,50", "acres", "1.2.3", "-5"]) expect(readLot(text), text).toBeNaN();
    // The unit beside the box decides, unless the text names one or is a fraction.
    expect([readLot("90", "sqft"), readLot("2", "acres"), readLot("7,500 sqft", "acres"), readLot("1/4", "sqft")]).toEqual([90, 87_120, 7_500, 10_890]);
  });

  it("shows a lot in acres only where nothing is lost", () => {
    expect([null, 7_500, 10_890, 43_560, 87_120, 108_900, 50_000].map(lotAsTyped)).toEqual([
      { text: "", unit: "sqft" }, { text: "7,500", unit: "sqft" }, { text: "10,890", unit: "sqft" }, { text: "1", unit: "acres" }, { text: "2", unit: "acres" },
      { text: "2.5", unit: "acres" }, { text: "50,000", unit: "sqft" },
    ]);
  });
});

it("a price is the full one, or none", () => {
  const read = (price: string) => homePrice.safeParse({ homeId: "h1", price, version: 1 });
  expect(["$1,150,000", "1.15M", "850k", "", "0"].map((price) => read(price).data?.price)).toEqual([1_150_000, 1_150_000, 850_000, null, null]);
  expect(messages(read("925"))).toEqual({ price: "Enter the full price, like 925,000." });
  expect(messages(read("200000000"))).toEqual({ price: "Enter $100,000,000 or less." });
});

describe("a text for buyers", () => {
  const read = (description: string) => homeDescription.safeParse({ description, homeId: "h1", version: 1 });

  it("keeps its lines and is counted as people count", () => {
    expect(read(" Quiet street.\n\nBig garden. ").data?.description).toBe("Quiet street.\n\nBig garden.");
    expect(read("  ").data?.description).toBeNull();
    expect(read("\u{1F333}".repeat(2_000)).success).toBe(true);
    expect(messages(read("a".repeat(2_001)))).toEqual({ description: "Keep it to 2,000 characters." });
    expect(photoCaption.parse({ caption: " Kitchen,\n new in 2024 ", homeId: "h1", photoId: "p1", version: 1 }).caption).toBe("Kitchen, new in 2024");
    expect(messages(photoCaption.safeParse({ caption: "a".repeat(121), homeId: "h1", photoId: "p1", version: 1 }))).toEqual({ caption: "Keep it to 120 characters." });
  });

  it("holds every number a home has, and no way around LiberDoor", () => {
    for (const text of [
      "Built in 1924, 1,850 sqft on a 6,000 sqft lot.", "Asking $1,150,000, reduced from $1,225,000.", "3 bed/2.5 bath, 90042.", "New roof 2019, new HVAC 2021, 200 amp panel.",
      "Open plan.Great light.", "ADU of 1,200 sq.ft/2 beds. HOA $350/month.", "2 miles from the 110 and 5 minutes to Metro's A line.", "Assessor's parcel 5732-012-034.", "10-year warranty, 24/7 security, R-1 zoning.",
    ]) expect(homeTextProblem(text, 2_000), text).toBe("");
    expect(homeTextProblem("Call me: (310) 555-0100", 2_000)).toBe("This looks like a phone number. Leave it out: buyers reach you on LiberDoor.");
    expect(homeTextProblem("See www.1200oak.com", 2_000)).toContain("a link");
    expect(homeTextProblem("nora at example dot com", 120)).toContain("an email address");
  });
});

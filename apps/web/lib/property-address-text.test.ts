import { describe, expect, it } from "vitest";
import { cityOf, lacksNumber, looksLikeAddress, readAddress, shortStreet, spreadAddress, tidyStreet } from "./property-address-text";

describe("street names", () => {
  it.each([
    ["1248 North Lake Avenue", "1248 N Lake Ave"],
    ["245 North Avenue 64", "245 N Avenue 64"],
    ["1200 North Street", "1200 North St"],
    ["1200 South Broadway", "1200 S Broadway"],
    ["10 Court Street", "10 Court St"],
    ["1900 Avenue of the Stars", "1900 Avenue of the Stars"],
    ["500 Main Street West", "500 Main St W"],
    ["77 Pacific Coast Highway", "77 Pacific Coast Hwy"],
    ["1200 Oak Av", "1200 Oak Ave"],
    ["12 Broadway", "12 Broadway"],
    ["43500 10th Street West", "43500 10th St W"],
    ["1234 1/2 North Lake Avenue", "1234 1/2 N Lake Ave"],
  ])("%s is written %s", (long, short) => { expect(shortStreet(long)).toBe(short); });

  it("gets its capitals back when it was typed in a hurry", () => {
    expect(["1200 oak street", "1200 N OAK ST.", "0 avenue d", "12 1st st", "77 McKinley Avenue", "5 saint-louis way"].map(tidyStreet)).toEqual([
      "1200 Oak St", "1200 N Oak St.", "0 Avenue D", "12 1st St", "77 McKinley Ave", "5 Saint-Louis Way",
    ]);
  });
});

describe("an address somebody types", () => {
  it("starts with a number and the beginning of a name", () => {
    expect(["1200 oa", "12½ Main St", "77B Ocean", " 5 El Ma"].map(looksLikeAddress)).toEqual([true, true, true, true]);
    expect(["", "1200", "1200 o", "Pasadena", "91104", "oak street 1200"].map(looksLikeAddress)).toEqual([false, false, false, false, false, false]);
  });

  it.each<[string, [street: string, unit?: string, city?: string, zip?: string]]>([
    ["1200 Oak Street, Pasadena, CA 91104", ["1200 Oak Street", "", "Pasadena", "91104"]],
    ["1200 oak st pasadena ca", ["1200 oak st", "", "pasadena"]],
    ["1200 oak st pasadena ca 91104, USA", ["1200 oak st", "", "pasadena", "91104"]],
    ["1200 Oak St, Unit 4, Pasadena, California, USA", ["1200 Oak St", "Unit 4", "Pasadena"]],
    ["1200 Oak St Apt. 4b Pasadena", ["1200 Oak St", "Apt 4B", "Pasadena"]],
    ["1200 Oak St #4 South Pasadena", ["1200 Oak St", "Unit 4", "South Pasadena"]],
    ["1200 Broadway # 4, Santa Monica 90401", ["1200 Broadway", "Unit 4", "Santa Monica", "90401"]],
    ["1200 Oak St Pasadena #4", ["1200 Oak St", "Unit 4", "Pasadena"]],
    ["1200 Oak St, 4B, Pasadena", ["1200 Oak St", "Unit 4B", "Pasadena"]],
    ["1200 Oak St, Rear house, Pasadena", ["1200 Oak St", "Rear house", "Pasadena"]],
    ["1200 Oak St Rear", ["1200 Oak St", "Rear"]],
    ["1200 Oak St Apt 4", ["1200 Oak St", "Apt 4"]],
    ["1200 Oak St W", ["1200 Oak St W"]],
    ["1200 Oak St W Unit 4", ["1200 Oak St W", "Unit 4"]],
    ["1200 Oak St West Hollywood", ["1200 Oak St", "", "West Hollywood"]],
    ["1200 Oak St 91104-1234", ["1200 Oak St", "", "", "91104"]],
    ["12345 Oak", ["12345 Oak"]],
    ["100 Main St, Las Vegas, NV 89101", ["100 Main St", "", "Las Vegas, NV", "89101"]],
    // Words that end a street can also begin one.
    ["3620 W Plaza del Amo", ["3620 W Plaza del Amo"]],
    ["3620 W Plaza del Amo #12, Torrance", ["3620 W Plaza del Amo", "Unit 12", "Torrance"]],
    ["100 N Avenue 57 Los Angeles", ["100 N Avenue 57 Los Angeles"]],
    ["1234 State Highway 138", ["1234 State Highway 138"]],
    ["1234 State Highway 138 Littlerock", ["1234 State Highway 138", "", "Littlerock"]],
    // The towns around Lancaster have a 10th St W and a 10th St E. Elsewhere the direction stands in front, or begins a town.
    ["43500 10th St W Lancaster", ["43500 10th St W", "", "Lancaster"]],
    ["38700 5th Street East Palmdale CA", ["38700 5th Street East", "", "Palmdale"]],
    ["100 W 3rd St South Gate", ["100 W 3rd St", "", "South Gate"]],
    ["42000 50th St W Quartz Hill 93536", ["42000 50th St W", "", "Quartz Hill", "93536"]],
    ["43500 10th St W", ["43500 10th St W"]],
    ["4500 3rd St East Los Angeles", ["4500 3rd St", "", "East Los Angeles"]],
    ["8600 3rd St South Gate", ["8600 3rd St", "", "South Gate"]],
    ["1200 65th St North Long Beach", ["1200 65th St", "", "North Long Beach"]],
    ["8600 3rd St West Hollywood", ["8600 3rd St", "", "West Hollywood"]],
    // The house behind.
    ["1234½ Oak St Pasadena", ["1234 1/2 Oak St", "", "Pasadena"]],
    ["1234 1/2 N Avenue 57", ["1234 1/2 N Avenue 57"]],
    ["1234 1/2 Avenue 57", ["1234 1/2 Avenue 57"]],
    // A place in a park for mobile homes.
    ["24303 Woolsey Canyon Rd Sp 12", ["24303 Woolsey Canyon Rd", "Space 12"]],
    ["24303 Woolsey Canyon Rd Lot 12, Canoga Park", ["24303 Woolsey Canyon Rd", "Lot 12", "Canoga Park"]],
    ["1200 North Street, Pasadena", ["1200 North Street", "", "Pasadena"]],
    ["1 Space Center Dr", ["1 Space Center Dr"]],
    ["1 Space Center Dr #8", ["1 Space Center Dr", "Unit 8"]],
    ["1 Space Center Dr Apt 8, Redondo Beach", ["1 Space Center Dr", "Apt 8", "Redondo Beach"]],
    // A unit that is still being typed is no town.
    ["1200 Oak St ap", ["1200 Oak St"]],
    ["1200 Oak St, unit #", ["1200 Oak St"]],
    ["1200 Oak St #", ["1200 Oak St"]],
    ["1200 Oak St Sun Valley", ["1200 Oak St", "", "Sun Valley"]],
    // Nothing is taken for the state or a ZIP code that belongs to the name.
    ["1200 E California", ["1200 E California"]],
    ["1200 E California Blvd, Pasadena, CA", ["1200 E California Blvd", "", "Pasadena"]],
    ["Unit 4, 1200 Oak St", ["Unit 4, 1200 Oak St"]],
  ])("%s", (text, [street, unit = "", city = "", zip = ""]) => { expect(readAddress(text)).toEqual({ city, street, unit, zip }); });
});

it.each<[typed: string, town: string, street: string]>([
  ["1234 Broadway Los Angeles", "Los Angeles", "1234 Broadway"], ["1234 broadway los angeles CA", "Los Angeles", "1234 broadway"], ["1234 Broadway Pasadena", "Los Angeles", "1234 Broadway Pasadena"],
  ["1200 N Lancaster", "Lancaster", "1200 N Lancaster"], ["1200 Via Pasadena", "Pasadena", "1200 Via Pasadena"], ["1200 Pasadena", "Pasadena", "1200 Pasadena"], ["1200 Oak St Pasadena", "Pasadena", "1200 Oak St"],
])("knows where %s ends when the town is %s", (typed, town, street) => {
  expect(readAddress(typed, town).street).toBe(street);
  if (!/ St /.test(typed)) expect(readAddress(typed).street.replace(/ CA$/, "")).toBe(typed.replace(/ CA$/, ""));
});

it("misses the house number only where there is none, also in a text that was pasted with a space in front", () => {
  expect(["1200 Oak St", " 1200 Oak St", "12", " ", ""].filter(lacksNumber)).toEqual([]);
  expect(["Oak St 1200", " Oak", "#4, 1200 Oak St"].map(lacksNumber)).toEqual([true, true, true]);
});

it("spreads a line over the boxes and leaves what it does not say", () => {
  const boxes = { city: "Altadena", street: "", unit: "2", zip: "91001" };
  const after = (street: string) => { const { city, street: line, unit, zip } = spreadAddress({ ...boxes, street }); return [line, unit, city, zip]; };
  expect(after("99999 Nowhere Rd, Pasadena, CA 91104")).toEqual(["99999 Nowhere Rd", "2", "Pasadena", "91104"]);
  expect(after("1200 Oak Grove Dr #5")).toEqual(["1200 Oak Grove Dr", "Unit 5", "Altadena", "91001"]);
  expect(after("1200 Oak Grove Dr")).toEqual(["1200 Oak Grove Dr", "2", "Altadena", "91001"]);
});

describe("the town on letters to a ZIP code", () => {
  const areas = ["Bell", "Bell Gardens", "Beverly Hills", "Glendale", "Los Angeles", "Vernon", "West Hollywood"].map((name) => ({ name, type: "city" as const }));
  it.each([
    ["90026", "Echo Park and Silver Lake", "Los Angeles"], ["90056", "Ladera Heights", "Los Angeles"], ["90058", "Vernon", "Vernon"], ["90069", "Hollywood Hills and West Hollywood", "West Hollywood"],
    ["90094", "Playa Vista", "Playa Vista"], ["90201", "Bell Gardens, Bell and Cudahy", "Bell Gardens"], ["90210", "Beverly Hills", "Beverly Hills"], ["90291", "Venice", "Venice"],
    ["91040", "Sunland and Shadow Hills", "Sunland"], ["91436", "Encino", "Encino"],
    // Other names than what is there.
    ["91214", "La Crescenta and Glendale", "La Crescenta"], ["91401", "Valley Glen and Sherman Oaks", "Van Nuys"],
  ])("%s", (name, city, town) => { expect(cityOf({ city, name }, areas)).toBe(town); });
});

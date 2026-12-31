import { describe, expect, it } from "vitest";
import { areaContext, areaInText, areaName, liesIn, packArea, partInText, unpackArea, wishName, type Area } from "./areas";
import { createAreaIndex, ownHits, plainText } from "./area-search";

const area = (slug: string, name: string, type: Area["type"], city: string | null = null, terms: string[] = [], parts: string[] = [], within: string[] = []): Area =>
  ({ box: [-118.3, 34, -118.1, 34.2], center: [-118.2, 34.1], city, name, parts, shape: null, slug, terms, type, within });

const AREAS = [
  area("los-angeles", "Los Angeles", "city", null, ["la"]),
  area("glendale", "Glendale", "city"),
  area("arcadia", "Arcadia", "city"),
  area("arcadia-unincorporated", "Unincorporated Arcadia", "neighborhood"),
  area("la-canada-flintridge", "La Canada Flintridge", "city", null, ["la canada"]),
  area("granada-hills", "Granada Hills", "neighborhood", "Los Angeles"),
  area("sherman-oaks", "Sherman Oaks", "neighborhood", "Los Angeles"),
  area("north-hollywood", "North Hollywood", "neighborhood", "Los Angeles", ["noho"]),
  area("northridge", "Northridge", "neighborhood", "Los Angeles", ["91324", "91325"]),
  area("mt-washington", "Mt. Washington", "neighborhood", "Los Angeles"),
  area("silverlake", "Silverlake", "neighborhood", "Los Angeles"),
  area("downtown-los-angeles", "Downtown Los Angeles", "neighborhood", "Los Angeles", ["dtla"]),
  area("downtown-long-beach", "Downtown Long Beach", "neighborhood", "Long Beach"),
  area("91344", "91344", "zip", "Granada Hills"),
  area("91325", "91325", "zip", "Northridge", [], ["northridge"]),
  area("91324", "91324", "zip", "Northridge"),
];
/** Places of every kind whose names have words in common. */
const VALLEYS = [
  area("los-angeles-county", "Los Angeles County", "region", null, ["la county", "anywhere", "whole county"]),
  area("san-fernando-valley", "San Fernando Valley", "region", null, ["valley", "sfv"]),
  area("san-gabriel-valley", "San Gabriel Valley", "region", null, ["sgv"]),
  area("gateway-cities", "Gateway Cities", "region", null, ["southeast la county"]),
  area("valley-glen", "Valley Glen", "neighborhood", "Los Angeles"),
  area("country-club-park", "Country Club Park", "neighborhood", "Los Angeles"),
  area("santa-clarita", "Santa Clarita", "city", null, [], ["valencia", "saugus"]),
  area("valinda", "Valinda", "neighborhood"),
  area("san-dimas", "San Dimas", "city"),
  area("pasadena", "Pasadena", "city"),
  area("south-pasadena", "South Pasadena", "city"),
  area("91104", "91104", "zip", "Pasadena", [], ["Bungalow Heaven"]),
  area("90803", "90803", "zip", "Long Beach", [], ["belmont shore", "naples"]),
];
const search = createAreaIndex(AREAS);
const slugs = (text: string) => search(text).hits.map((hit) => hit.area.slug);
const exact = (text: string) => search(text).exact.map(({ slug }) => slug);

describe("finding places by what people type", () => {
  it("takes an exact name in every usual spelling", () => {
    for (const text of ["Granada Hills", "granada-hills", "Granada Hills, CA", "Granada Hills, California", "  GRANADA   hills  "]) expect(exact(text), text).toEqual(["granada-hills"]);
    expect(exact("City of Glendale, CA")).toEqual(["glendale"]);
    expect(exact("La Cañada Flintridge")).toEqual(["la-canada-flintridge"]);
    expect(plainText("La Cañada Flintridge")).toBe("la canada flintridge");
    for (const [text, slug] of [["NoHo", "north-hollywood"], ["DTLA", "downtown-los-angeles"], ["LA", "los-angeles"]] as const) expect(exact(text), text).toEqual([slug]);
  });

  it("finds places from any word, partial words and another order", () => {
    expect(slugs("gran")[0]).toBe("granada-hills");
    expect(slugs("oaks")).toEqual(["sherman-oaks"]);
    expect(slugs("hills granada")[0]).toBe("granada-hills");
    expect(slugs("arca")).toEqual(["arcadia", "arcadia-unincorporated"]);
    expect(search("hills").hits[0]).toMatchObject({ area: { slug: "granada-hills" }, match: "word" });
  });

  it("reads a name that begins with the letters of the state both ways", () => {
    const names = ["Verne", "Mirada", "Puente", "Habra Heights", "Crescenta", "Rambla", "Vina", "Quinta"].map((name) => area(`la-${name.toLowerCase()}`, `La ${name}`, "city"));
    const many = createAreaIndex([...names, ...AREAS]);
    expect(many("la ca").exact.map(({ slug }) => slug)).toEqual(["los-angeles"]);
    expect(many("la ca").hits.map((hit) => hit.area.slug).slice(0, 2)).toEqual(["los-angeles", "la-canada-flintridge"]);
  });

  it("suggests what a typo means, but never picks it", () => {
    for (const [typo, slug] of [["granda hills", "granada-hills"], ["granada hils", "granada-hills"], ["grenada hills", "granada-hills"], ["sherman oacks", "sherman-oaks"], ["nortridge", "northridge"]] as const) {
      expect(exact(typo), typo).toEqual([]);
      expect(slugs(typo)[0], typo).toBe(slug);
    }
    expect(search("granda hills").hits[0]?.match).toBe("fuzzy");
  });

  it("drops near misses as soon as something matches as typed", () => {
    const more = createAreaIndex([...AREAS, area("santa-monica", "Santa Monica", "city"), area("san-marino", "San Marino", "city")]);
    expect(more("santa").hits.map((hit) => hit.area.slug)).toEqual(["santa-monica"]);
    expect(more("snta monica").hits[0]?.area.slug).toBe("santa-monica");
  });

  it("suggests other spellings and short forms", () => {
    for (const [text, slug] of [["silver lake", "silverlake"], ["shermanoaks", "sherman-oaks"], ["mount washington", "mt-washington"], ["n hollywood", "north-hollywood"]] as const) {
      expect(exact(text), text).toEqual([]);
      expect(slugs(text)[0], text).toBe(slug);
    }
  });

  it("prefers a place's own name over another place that carries it", () => {
    expect(exact("Northridge")).toEqual(["northridge"]);
    expect(slugs("Northridge").slice(0, 2)).toEqual(["northridge", "91325"]);
    expect(search("northridge").hits.find((hit) => hit.area.slug === "91325")?.part).toBe("Northridge");
    expect(exact("91325")).toEqual(["91325"]);
    expect(exact("91344-1234")).toEqual(["91344"]);
    expect(exact("Arcadia")).toEqual(["arcadia"]);
  });

  it("leaves the choice to the person when a name says too little", () => {
    expect(exact("Downtown")).toEqual([]);
    expect(slugs("Downtown").sort()).toEqual(["downtown-long-beach", "downtown-los-angeles"]);
  });

  it("lists ZIP codes first for digits, and answers nothing for nothing", () => {
    expect(slugs("913")).toEqual(["91324", "91325", "91344", "northridge"]);
    expect([search("").hits, search("   ").exact, exact("CA")]).toEqual([[], [], []]);
    expect(search("a", 3).hits).toHaveLength(3);
  });
});

describe("finding what people mean", () => {
  const search = createAreaIndex(VALLEYS);
  const slugs = (text: string) => search(text).hits.map((hit) => hit.area.slug);
  const exact = (text: string) => search(text).exact.map(({ slug }) => slug);

  it("takes the ZIP code of a copied address line", () => {
    for (const text of ["Pasadena, CA 91104", "Pasadena, CA 91104-1234", "Pasadena 91104", "91104 Pasadena", "pasadena, ca  91104, USA"]) {
      expect(exact(text), text).toEqual(["91104"]);
      expect(slugs(text)[0], text).toBe("91104");
    }
    expect(slugs("Pasadena, CA 91104")).toEqual(["91104", "pasadena", "south-pasadena"]);
    // While it is being typed the city stays in the list, and an unknown one says nothing against the city.
    for (const text of ["Pasadena, CA 9", "Pasadena, CA 911", "Pasadena, CA 91199"]) expect(slugs(text)[0], text).toBe("pasadena");
  });

  it("leaves a street address to the lookup of addresses", () => {
    for (const text of ["905 Sample Court, Pasadena, CA 91104", "905 Sample Ct 91104", "12345 Ventura Blvd"]) expect(search(text), text).toEqual({ exact: [], hits: [], outside: false });
  });

  it("puts a region with the word before a small place that begins with it", () => {
    expect(slugs("valley")).toEqual(["san-fernando-valley", "san-gabriel-valley", "valley-glen"]);
    expect(exact("the Valley")).toEqual(["san-fernando-valley"]);
    expect(slugs("val")).toEqual(["san-fernando-valley", "san-gabriel-valley", "valinda", "valley-glen", "santa-clarita"]);
    // A city that begins with it still comes first.
    expect(slugs("san")).toEqual(["san-dimas", "santa-clarita", "san-gabriel-valley", "san-fernando-valley"]);
  });

  it("puts the start of a name before the start of another name", () => {
    const more = createAreaIndex([area("eastside-la", "Eastside LA", "region", null, ["northeast la", "eastside"]), area("northridge", "Northridge", "neighborhood", "Los Angeles")]);
    expect(more("north").hits.map((hit) => hit.area.slug)).toEqual(["northridge", "eastside-la"]);
    expect(more("northeast LA").exact.map(({ slug }) => slug)).toEqual(["eastside-la"]);
  });

  it("knows the whole county by every name, and guesses nothing instead", () => {
    for (const text of ["Los Angeles County", "LA County", "la county, ca", "anywhere", "Whole county"]) expect(exact(text), text).toEqual(["los-angeles-county"]);
    expect(slugs("county")).toEqual(["los-angeles-county", "gateway-cities"]);
  });

  it("says which part was named, below every name of its own", () => {
    expect(search("Valencia")).toMatchObject({ exact: [{ slug: "santa-clarita" }], hits: [{ match: "exact", part: "Valencia" }] });
    expect(search("belmont").hits).toMatchObject([{ area: { slug: "90803" }, match: "prefix", part: "Belmont Shore" }]);
    expect(search("santa clarita").hits[0]).not.toHaveProperty("part");
  });

  it("offers the ZIP codes of a town after the town, and never as an answer to its name", () => {
    expect(slugs("Pasadena")).toEqual(["pasadena", "south-pasadena", "91104"]);
    expect(exact("Pasadena")).toEqual(["pasadena"]);
    expect(search("Pasadena").hits[1]).not.toHaveProperty("part");
    expect([exact("Long Beach"), slugs("Long Beach")]).toEqual([[], ["90803"]]);
  });

  it("puts every place with the word in its name before a part, and before what lies in a town of that name", () => {
    const more = createAreaIndex([
      area("wrigley", "Wrigley", "neighborhood", "Long Beach"), area("90803", "90803", "zip", "Long Beach"), area("downtown-long-beach", "Downtown Long Beach", "neighborhood", "Long Beach"),
      area("90028", "90028", "zip", "Hollywood"), area("90210", "90210", "zip", "Beverly Hills"), area("beverly-hills", "Beverly Hills", "city"), area("hollywood", "Hollywood", "neighborhood"),
      area("manhattan-beach", "Manhattan Beach", "city", null, [], ["hill section"]), area("west-hollywood", "West Hollywood", "city"),
    ]);
    expect(more("long beach").hits.map((hit) => hit.area.slug)).toEqual(["downtown-long-beach", "90803", "wrigley"]);
    expect(more("wrigley long beach").hits.map((hit) => hit.area.slug)).toEqual(["wrigley"]);
    expect(more("hills").hits.map((hit) => hit.area.slug)).toEqual(["beverly-hills", "manhattan-beach", "90210"]);
    expect(more("hollywood").hits.map((hit) => hit.area.slug)).toEqual(["hollywood", "west-hollywood", "90028"]);
  });

  it("tells a place outside the county from one it does not know", () => {
    for (const text of ["San Diego", "san diego, ca", "San Die", "Anaheim, CA 92801", "92801", "Orange County", "Las Vegas, NV", "new york"]) expect(search(text), text).toEqual({ exact: [], hits: [], outside: true });
    for (const text of ["Topanga", "xyz", "10", "Ventura Blvd", "Riverside Dr"]) expect(search(text).outside, text).toBe(false);
    // Whatever matches as typed wins, and three letters say too little.
    expect(search("san").outside).toBe(false);
    expect(slugs("san d")).toEqual(["san-dimas"]);
  });
});

describe("finding one's own homes", () => {
  const oak = { search: "100 Oak St Pasadena 91104", title: "100 Oak St" };
  const elm = { search: "7 Elm Ave Unit 4 Glendale 91203", title: "7 Elm Ave" };
  const find = (text: string) => ownHits([oak, elm], text);

  it("finds them by any words of the address", () => {
    for (const text of ["oak", "10", "100 oak st pasadena", "91104 Oak", "Oak St, Pas"]) expect(find(text), text).toEqual([oak]);
    expect(find("elm 4")).toEqual([elm]);
  });

  it("leaves the name of a town and a ZIP code to the places", () => {
    for (const text of ["pasadena", "Pasaden", "91104", "glendale 91203", "oak glendale", ""]) expect(find(text), text).toEqual([]);
  });
});

describe("place names", () => {
  it("tell the land outside a city from the city", () => {
    expect(areaName({ city: null, label: "Acton (Unincorporated)" })).toBe("Acton");
    expect(areaName({ city: null, label: "Arcadia (Unincorporated)" })).toBe("Unincorporated Arcadia");
    expect(areaName({ city: "Long Beach", label: "Downtown" })).toBe("Downtown Long Beach");
  });
  it("are spelled like the signs in the street", () => {
    const name = (label: string) => areaName({ city: null, label });
    expect([name("La Canada Flintridge"), name("Silverlake"), name("Covina (Charter Oak) (Unincorporated)"), name("Covina (Unincorporated)"), name(name("Playa Del Rey"))])
      .toEqual(["La Cañada Flintridge", "Silver Lake", "Charter Oak", "Unincorporated Covina", "Playa del Rey"]);
  });
  it("say what kind of place it is", () => {
    expect([...AREAS, ...VALLEYS].filter(({ slug }) => ["arcadia", "arcadia-unincorporated", "silverlake", "91344", "san-gabriel-valley", "los-angeles-county"].includes(slug)).map(areaContext))
      .toEqual(["City", "Community", "Neighborhood in Los Angeles", "ZIP code in Granada Hills", "Everything on LiberDoor", "Region"]);
    expect(areaContext({ city: null, type: "zip" })).toBe("ZIP code");
  });
  it("stand in the middle of a sentence", () => {
    const text = (slug: string) => areaInText([...AREAS, ...VALLEYS].find((one) => one.slug === slug)!);
    expect([text("san-fernando-valley"), text("los-angeles-county"), text("pasadena")]).toEqual(["the San Fernando Valley", "Los Angeles County", "Pasadena"]);
    expect(areaInText({ name: "Westside LA", type: "region" })).toBe("Westside LA");
  });
  it("say where a part of a place is", () => {
    const place = (slug: string) => VALLEYS.find((one) => one.slug === slug)!;
    expect(partInText("Valencia", place("santa-clarita"))).toBe("Valencia is in Santa Clarita.");
    expect(partInText("Belmont Shore", place("90803"))).toBe("Belmont Shore is in 90803, Long Beach.");
    expect(partInText("Topanga", { city: "Topanga", name: "90290", type: "zip" })).toBe("Topanga is in 90290.");
    expect(partInText("Van Nuys", place("san-fernando-valley"))).toBe("Van Nuys is in the San Fernando Valley.");
  });
  it("say more than a number among a buyer's wishes", () => {
    const wish = (city: string | null, label: string) => wishName({ city, label });
    expect([wish("Echo Park and Silver Lake", "90026"), wish("Long Beach", "90803"), wish("Bell Gardens, Bell and Cudahy", "90201"), wish(null, "90095")])
      .toEqual(["Echo Park 90026", "Long Beach 90803", "Bell Gardens 90201", "90095"]);
    expect([wish(null, "Los Angeles County"), wish(null, "Acton (Unincorporated)"), wish("Long Beach", "Downtown"), wish("Long Beach", "Downtown Long Beach")])
      .toEqual(["Anywhere in Los Angeles County", "Acton", "Downtown Long Beach", "Downtown Long Beach"]);
  });
  it("know what lies in what", () => {
    const encino = area("encino", "Encino", "neighborhood", "Los Angeles", [], [], ["los-angeles", "san-fernando-valley"]);
    expect(["los-angeles", "san-fernando-valley", "los-angeles-county", "pasadena", "encino"].map((other) => liesIn(encino, other))).toEqual([true, true, true, false, false]);
    expect(liesIn({ slug: "los-angeles-county" }, "los-angeles-county")).toBe(false);
  });
  it("survive the trip to the browser", () => {
    const all = [...AREAS, ...VALLEYS, area("encino", "Encino", "neighborhood", "Los Angeles", [], [], ["los-angeles"])];
    expect(all.map((item) => unpackArea(JSON.parse(JSON.stringify(packArea(item)))))).toEqual(all);
    // A list that a browser kept from before places had parts.
    expect(unpackArea(packArea(all[0]!).slice(0, 7) as ReturnType<typeof packArea>)).toEqual(all[0]);
  });
});

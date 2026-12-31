import { describe, expect, it } from "vitest";
import { areasUnder, FEW_BUYERS, FIRST_ZOOM, listsBuyers, onlyPlace, placeNames, pinsAt, pinsFor, pinSteps, pinsUnder, placesText, wantText, type Pin } from "../../lib/map-pins";
import { scaleAt, toWorld } from "../../lib/map-projection";
import { numbers } from "./numbers.test-helper";
import { buildPins } from "./pins";

const place = (slug: string, center: [number, number], type: "city" | "neighborhood" | "zip" = "city", city: string | null = null) => ({ center, city, name: slug.toUpperCase(), slug, type });
/** Buyers as the search sends them: the places of each one. */
function pinsOf(places: ReturnType<typeof place>[], buyers: string[][]) {
  const slugs = Object.fromEntries(places.map(({ slug }, index) => [String(index + 1), slug]));
  const numberOf = new Map(Object.entries(slugs).map(([number, slug]) => [slug, number]));
  return buildPins(new Map(places.map((one) => [one.slug, one])), buyers.map((wanted) => wanted.map((slug) => numberOf.get(slug)).join(",")).join(";"), slugs);
}

describe("pins on the map", () => {
  it("count different people, show every wanted place once and never lie on each other, at every zoom", () => {
    const next = numbers(7);
    const places = Array.from({ length: 120 }, (_, index) => place(`p${index}`, [-118.9 + next() * 1.2, 33.75 + next()], index % 3 ? "zip" : "city"));
    const buyers = Array.from({ length: 700 }, () => [...new Set(Array.from({ length: 1 + Math.floor(next() * 5) }, () => places[Math.floor(next() ** 2 * places.length)]!.slug))]);
    const pins = pinsOf(places, buyers);
    const wanted = new Set(buyers.flat());

    for (const zoom of [FIRST_ZOOM, ...pinSteps(pins).filter(Boolean).flatMap((step) => [step - 0.01, step]), 15]) {
      const shown = pinsAt(pins, zoom);
      const under = shown.map(({ index }) => areasUnder(pins, index, zoom));
      expect(under.flat().sort()).toEqual([...wanted].sort());
      shown.forEach((pin, own) => {
        const people = buyers.filter((slugs) => slugs.some((slug) => under[own]!.includes(slug))).length;
        expect([pin.count, pin.places]).toEqual([people, under[own]!.length]);
      });
      const middles = shown.map(({ at }) => toWorld(at).map((side) => side * scaleAt(zoom)));
      const closest = Math.min(...middles.flatMap(([x, y], own) => middles.slice(own + 1).map(([left, top]) => Math.hypot(left! - x!, top! - y!))));
      expect(closest).toBeGreaterThan(45);
    }
  });

  it("are found by the places they stand for, together or apart", () => {
    // Pasadena and Altadena are four kilometres apart, Long Beach is far away.
    const pins = pinsOf([place("pasadena", [-118.139, 34.16]), place("altadena", [-118.136, 34.193]), place("long-beach", [-118.16, 33.8])], [["pasadena", "altadena"], ["pasadena"], ["altadena"], ["pasadena"], ["long-beach"]]);
    const at = (zoom: number, ...slugs: string[]) => pinsAt(pins, zoom).filter(({ index }) => pinsFor(pins, slugs, zoom).has(index)).map(wantText);
    expect(at(8, "altadena")).toEqual(["4 buyers want PASADENA or a place close by"]);
    expect(at(12, "altadena")).toEqual(["2 buyers want ALTADENA"]);
    expect(at(12, "altadena", "long-beach").sort()).toEqual(["1 buyer wants LONG-BEACH", "2 buyers want ALTADENA"]);
    expect(at(12, "nowhere")).toEqual([]);
  });

  it("know the largest region and the city their place lies in, but not the county", () => {
    const at = (slug: string, type: "city" | "region", lng: number, within: string[] = []) => ({ center: [lng, 34] as [number, number], city: null, name: slug, slug, type, within });
    const places = [at("rolling-hills", "city", -118.3, ["hills", "bay"]), at("hills", "region", -118.1, ["bay"]), at("bay", "region", -117.9), at("los-angeles-county", "region", -117.7), at("malibu", "city", -118.7, ["gone"])];
    const pins = buildPins(new Map(places.map((one) => [one.slug, one])), "1,2,3,4,5", Object.fromEntries(places.map(({ slug }, index) => [String(index + 1), slug])));
    expect(Object.fromEntries(pins.map(({ areas, around }) => [areas[0], around]))).toEqual({ bay: ["bay"], hills: ["bay"], "los-angeles-county": [], malibu: ["malibu"], "rolling-hills": ["bay", "rolling-hills"] });
  });

  it("list their buyers when they stand for one place, or for few people", () => {
    const twoTowns = [place("pasadena", [-118.139, 34.16]), place("altadena", [-118.136, 34.193])];
    const pins = pinsOf(twoTowns, [["pasadena", "altadena"], ["pasadena"]]);
    const [few] = pinsAt(pins, 8);
    expect([few!.count, few!.places, listsBuyers(few!)]).toEqual([2, 2, true]);
    expect(pinsUnder(pins, few!.index, 8).map(({ names }) => names)).toEqual([["PASADENA"], ["ALTADENA"]]);
    const buyers = Array.from({ length: FEW_BUYERS + 1 }, (_, index) => [index % 2 ? "pasadena" : "altadena"]);
    const [many] = pinsAt(pinsOf(twoTowns, buyers), 8);
    expect([many!.count, listsBuyers(many!)]).toEqual([FEW_BUYERS + 1, false]);
    expect(pinsAt(pinsOf(twoTowns, [...buyers, ...buyers, ...buyers]), 13).map((pin) => [pin.names, listsBuyers(pin)]).sort()).toEqual([[["ALTADENA"], true], [["PASADENA"], true]]);
    expect([["A"], ["A", "B"], ["A", "B", "C"], ["A", "B", "C", "D"]].map(placeNames)).toEqual(["A", "A and B", "A, B and C", "A, B and 2 more"]);
  });

  it("lead to their only place by its own name, also when somebody there wants all of the county", () => {
    const [county, pasadena, altadena] = [place("los-angeles-county", [-118.14, 34.17]), place("pasadena", [-118.139, 34.16]), place("altadena", [-118.136, 34.193])];
    const under = (...wanted: ReturnType<typeof place>[]) => {
      const pins = pinsOf(wanted, wanted.flatMap(({ slug }, index) => Array.from({ length: wanted.length - index }, () => [slug])));
      return onlyPlace(pinsUnder(pins, pinsAt(pins, 8)[0]!.index, 8));
    };
    // Close by, in the very same place, or alone.
    for (const wanted of [[county, pasadena], [{ ...county, center: pasadena.center }, pasadena], [pasadena]]) expect(under(...wanted)).toEqual({ name: "PASADENA", slug: "pasadena" });
    expect([under(county), under(pasadena, altadena), under(county, pasadena, altadena)]).toEqual([null, null, null]);
  });

  it("are named after a town and not after a ZIP code when they stand for both", () => {
    const pins = pinsOf([place("91423", [-118.43, 34.147], "zip"), place("sherman-oaks", [-118.447, 34.15], "neighborhood"), place("91604", [-118.393, 34.14], "zip")], [["91423"], ["91423"], ["91604"], ["sherman-oaks"]]);
    expect(pinsAt(pins, 8).map(wantText)).toEqual(["4 buyers want SHERMAN-OAKS or one of 2 places close by"]);
    expect(pinsAt(pins, 14).map(wantText).sort()).toEqual(["1 buyer wants 91604", "1 buyer wants SHERMAN-OAKS", "2 buyers want 91423"]);
  });

  it("carry the town's name where a ZIP code has the same middle, however many want the ZIP code", () => {
    const [pin, ...others] = pinsOf([place("91001", [-118.136, 34.19], "zip"), place("altadena", [-118.136, 34.19])], [["91001"], ["91001"], ["altadena", "91001"]]);
    expect(others).toEqual([]);
    expect(pin).toMatchObject({ areas: ["altadena", "91001"], count: 3, from: 0, names: ["ALTADENA", "91001"] } satisfies Partial<Pin>);
    expect(placesText(pinsAt([pin!], 10)[0]!)).toBe("ALTADENA or 91001");
    expect(placesText({ names: ["A", "B", "C"], places: 6 })).toBe("A or B or one of 4 places close by");
  });

  it("say where a ZIP code is, unless the name of that place stands beside it", () => {
    const [glendale, echoPark] = [[-118.25, 34.14], [-118.26, 34.08]] as [number, number][];
    const pins = pinsOf(
      [place("91205", glendale!, "zip", "GLENDALE"), place("glendale", glendale!), place("90026", echoPark!, "zip", "Echo Park and Silver Lake"), place("90210", [-118.41, 34.1], "zip")],
      [["91205", "glendale", "90026", "90210"]],
    );
    expect(Object.fromEntries(pins.map(({ areas: [slug], names }) => [slug, names]))).toEqual({ 90026: ["Echo Park 90026"], 90210: ["90210"], glendale: ["GLENDALE", "GLENDALE 91205"] });
    expect(pinsAt(pins, 12).map(wantText).sort()).toEqual(["1 buyer wants 90210", "1 buyer wants Echo Park 90026", "1 buyer wants GLENDALE or 91205"]);
    expect(placeNames(["Echo Park 90026", "Echo Park", "Pasadena 91101"])).toBe("90026, Echo Park and Pasadena 91101");
  });

  it("leave out a place this server does not know yet, and need no buyers", () => {
    expect(buildPins(new Map(), "1;2,1", { 1: "new", 2: "newer" })).toEqual([]);
    expect(buildPins(new Map([["a", place("a", [-118, 34])]]), "", { 1: "a" })).toEqual([]);
  });
});

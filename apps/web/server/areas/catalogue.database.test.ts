import { prisma } from "@liber/db";
import { describe, expect, it } from "vitest";
import { areaContext, partInText } from "../../lib/areas";
import { areaCatalogue } from "./catalogue";

describe("the places LiberDoor covers", () => {
  it("all have a name of their own", async () => {
    const { areas } = await areaCatalogue();
    expect(areas.length).toBeGreaterThan(600);
    const names = areas.map(({ name }) => name.toLowerCase());
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it("stand on the map where people look for them", async () => {
    const { bySlug } = await areaCatalogue();
    const at = (slug: string) => bySlug.get(slug)!.center.map((degrees) => Number(degrees.toFixed(2)));
    expect(at("pasadena")).toEqual([-118.14, 34.16]);
    // The middle of Long Beach lies in Signal Hill, that of Los Angeles in the hills, and most of 91702 in the forest above Azusa.
    expect(at("long-beach")).toEqual([-118.19, 33.77]);
    expect(at("91702")).toEqual([-117.9, 34.14]);
    expect([at("los-angeles"), at("los-angeles-county")]).toEqual([[-118.29, 34.02], [-118.29, 34.02]]);
    const [{ outside }] = await prisma.$queryRaw<{ outside: number }[]>`
      SELECT count(*)::int AS outside FROM public.service_areas area JOIN public.service_area_shapes own ON own.service_area_id = area.id
      WHERE area.active AND area.type <> 'region' AND NOT public.ST_Covers(own.shape, public.ST_SetSRID(public.ST_MakePoint(area.middle_lng, area.middle_lat), 4326))`;
    expect(outside).toBe(0);
  });

  it("are found by what people call them", async () => {
    const { search } = await areaCatalogue();
    const answers = Object.fromEntries(["Pasadena", "city of pasadena, ca", "91104-1234", "DTLA", "West LA", "K-Town", "90210"].map((text) => [text, search(text).exact.map(({ name }) => name)]));
    expect(answers).toEqual({
      "90210": ["90210"], "91104-1234": ["91104"], "city of pasadena, ca": ["Pasadena"], DTLA: ["Downtown Los Angeles"], "K-Town": ["Koreatown"], Pasadena: ["Pasadena"], "West LA": ["West Los Angeles"],
    });
  });

  it("say what is in a ZIP code, and what is around a place", async () => {
    const { areas, bySlug } = await areaCatalogue();
    expect(areas.filter(({ city, type }) => type === "zip" && !city)).toEqual([]);
    expect(["91104", "90210", "90026", "90265", "91011", "90274"].map((zip) => areaContext(bySlug.get(zip)!))).toEqual([
      "ZIP code in Pasadena", "ZIP code in Beverly Hills", "ZIP code in Echo Park and Silver Lake", "ZIP code in Malibu", "ZIP code in La Cañada Flintridge", "ZIP code in Palos Verdes Peninsula",
    ]);
    // The closest first. All of them lie in the county, so nobody has to be told.
    expect(["91316", "encino", "pasadena", "los-angeles", "malibu"].map((slug) => bySlug.get(slug)!.within)).toEqual([
      ["encino", "san-fernando-valley", "los-angeles"], ["san-fernando-valley", "los-angeles"], ["san-gabriel-valley"], [], ["90265"],
    ]);
    // More than half of each lies in Los Angeles. Burbank, Beverly Hills and West Hollywood do not.
    for (const slug of ["san-fernando-valley", "90210", "90069"]) expect(bySlug.get(slug)!.within, slug).not.toContain("los-angeles");
  });

  it("know the names of their parts, and say where those are", async () => {
    const { bySlug, search } = await areaCatalogue();
    const where = (text: string) => search(text).exact.map((area) => partInText(search(text).hits[0]!.part ?? "?", area));
    const said = Object.fromEntries(["topanga", "belmont shore", "BHPO", "Sawtelle", "newhall", "city terrace", "Fox Hills", "arts district", "warner center"].map((text) => [text, where(text)]));
    expect(said).toEqual({
      BHPO: ["BHPO is in 90210, Beverly Hills."], "Fox Hills": ["Fox Hills is in Culver City."], Sawtelle: ["Sawtelle is in West Los Angeles."], "arts district": ["Arts District is in Wholesale District."],
      "belmont shore": ["Belmont Shore is in 90803, Long Beach."], "city terrace": ["City Terrace is in East Los Angeles."], newhall: ["Newhall is in Santa Clarita."], topanga: ["Topanga is in 90290."],
      "warner center": ["Warner Center is in 91367, Woodland Hills."],
    });
    // Another name for all of a place says nothing about a part.
    for (const [text, slug] of [["frogtown", "elysian-valley"], ["HiFi", "historic-filipinotown"], ["Silver Lake", "silverlake"], ["La Cañada", "la-canada-flintridge"], ["valley", "san-fernando-valley"], ["everywhere", "los-angeles-county"]] as const) {
      expect(search(text).exact, text).toEqual([bySlug.get(slug)]);
      expect(search(text).hits[0], text).not.toHaveProperty("part");
    }
  });
});

import { prisma } from "@liber/db";
import { describe, expect, it } from "vitest";
import { areaContext, areaInText } from "../../lib/areas";
import { similarBuyers } from "../buyers/similar";
import { alone, approvedSeller, DEAR, found, wants } from "../search/search.test-helper";
import { home, refusal, undone } from "../test/database";
import { areaCatalogue } from "./catalogue";
import { SAME_PLACE } from "./home-areas";

type Region = { covered: number; slug: string; wanted: number };

describe("a region", () => {
  it("covers every place it is made of", async () => {
    // Overlaps are measured on outlines with fewer points, so a small neighborhood in a region counts as 98 %.
    const regions = await prisma.$queryRaw<Region[]>`
      SELECT region.slug, count(*)::int AS wanted, count(same.share)::int AS covered
      FROM geography_admin.la_county_regions() region JOIN public.service_areas area ON area.slug = region.slug AND area.active AND area.type = 'region'
      JOIN public.service_areas place ON place.active AND (place.slug = ANY (region.places) OR region.places = ARRAY['*'])
      LEFT JOIN public.service_area_overlaps same ON same.area_id = area.id AND same.other_id = place.id AND same.share >= 0.95
      GROUP BY region.slug`;
    expect(regions.length).toBe(12);
    for (const { covered, slug, wanted } of regions) expect(covered, slug).toBe(wanted);
    expect(regions.find(({ slug }) => slug === "los-angeles-county")!.wanted).toBe((await areaCatalogue()).areas.length);
  });

  it("is built once, however often somebody asks for it", () => undone(async (tx) => {
    const versions = () => tx.$queryRaw<{ slug: string; version: string }[]>`
      SELECT slug, current_geometry_id::text AS version FROM public.service_areas WHERE type = 'region' ORDER BY slug`;
    const before = await versions();
    await tx.$queryRaw`SELECT geography_admin.build_la_county_regions()`;
    expect(await versions()).toEqual(before);
    await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    // The county's own release checks still hold beside it.
    await tx.$queryRaw`SELECT geography_admin.assert_la_county_communities_current('la-county-06037-2026-07-12-v2-communities-2026-10-13')::text`;
  }));

  it("can be closed before a release is taken back, though a published buyer named it first", () => undone(async (tx) => {
    // Acton came with the release, Encino was there before.
    const { profileId } = await wants(tx, "Val Region", ["san-fernando-valley", "acton"]);
    await tx.$executeRaw`UPDATE public."BuyerProfile" SET status = 'PAUSED' WHERE status = 'ACTIVE' AND id <> ${profileId}`;
    await tx.serviceArea.updateMany({ data: { active: false }, where: { type: "region" } });
    const takeBack = async () => {
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await tx.$queryRaw`SELECT geography_admin.rollback_la_county_communities('la-county-06037-2026-07-12-v2-communities-2026-10-13')::text`;
    };
    expect((await refusal(tx, takeBack)).message).toContain("Rollback would deactivate");
    await tx.buyerDesiredServiceArea.create({ data: { buyerProfileId: profileId, position: 2, serviceAreaId: (await areaCatalogue()).bySlug.get("encino")!.id } });
    await takeBack();
    expect(await tx.serviceArea.findMany({ select: { active: true, slug: true }, where: { slug: { in: ["acton", "encino"] } }, orderBy: { slug: "asc" } })).toEqual([{ active: false, slug: "acton" }, { active: true, slug: "encino" }]);
  }));

  it("is found by what people call it, and said the way they say it", async () => {
    const { bySlug, search } = await areaCatalogue();
    const answer = (text: string) => search(text).exact.map(({ slug }) => slug);
    for (const [text, slug] of [
      ["the Valley", "san-fernando-valley"], ["SFV", "san-fernando-valley"], ["San Fernando Valley, CA", "san-fernando-valley"], ["Westside", "westside-la"], ["the westside", "westside-la"],
      ["Eastside", "eastside-la"], ["NELA", "eastside-la"], ["South LA", "south-la"], ["Central Los Angeles", "central-la"], ["SGV", "san-gabriel-valley"], ["Palos Verdes", "palos-verdes"],
      ["Palos Verdes Peninsula", "palos-verdes"], ["the South Bay", "south-bay"], ["the San Fernando Valley", "san-fernando-valley"], ["Valencia", "santa-clarita"], ["Newhall", "santa-clarita"], ["San Fernando", "san-fernando"], ["Santa Clarita", "santa-clarita"],
    ] as const) expect(answer(text), text).toEqual([slug]);
    expect(search("valley").hits.map(({ area }) => area.slug)).toEqual(expect.arrayContaining(["san-fernando-valley", "san-gabriel-valley", "antelope-valley"]));
    const valley = bySlug.get("san-fernando-valley")!;
    expect([areaContext(valley), areaInText(valley), areaInText(bySlug.get("westside-la")!), areaInText(bySlug.get("encino")!)]).toEqual(["Region", "the San Fernando Valley", "Westside LA", "Encino"]);
    // Names the county gives to something small beside the region or the city.
    expect(["palos-verdes-peninsula", "valencia", "westside", "eastside", "southeast", "central-los-angeles"].map((slug) => bySlug.get(slug)!.name))
      .toEqual(["Unincorporated Palos Verdes Peninsula", "Unincorporated Valencia", "Westside Long Beach", "Eastside Long Beach", "Southeast Long Beach", "Central Avenue"]);
  });

  it("means every place in it, whichever of the two somebody searches", () => alone(async (tx) => {
    await wants(tx, "Val Region", ["san-fernando-valley"]);
    await wants(tx, "Enzo Encino", ["encino"]);
    await wants(tx, "Bay South", ["south-bay"]);
    await wants(tx, "Lars Angeles", ["los-angeles"]);
    const viewer = await approvedSeller(tx);
    const who = async (area: string) => (await found(viewer, `area=${area}&price=${DEAR}`)).fit.sort();
    expect(await who("encino")).toEqual(["Enzo", "Lars", "Val"]);
    expect(await who("91316")).toEqual(["Enzo", "Lars", "Val"]);
    expect(await who("san-fernando-valley")).toEqual(["Enzo", "Lars", "Val"]);
    expect(await who("glendale")).toEqual(["Val"]);
    expect(await who("torrance")).toEqual(["Bay"]);
    expect(await who("south-bay")).toEqual(["Bay"]);
    expect((await found(null, `area=san-fernando-valley&price=${DEAR}`)).fit).toHaveLength(3);
  }));

  it("can be the whole county, for somebody who is open to all of it", () => alone(async (tx) => {
    await wants(tx, "Ann Anywhere", ["los-angeles-county"]);
    const viewer = await approvedSeller(tx);
    for (const area of ["encino", "91316", "malibu", "avalon", "south-bay", "los-angeles-county"]) expect((await found(viewer, `area=${area}&price=${DEAR}`)).fit, area).toEqual(["Ann"]);
    const inTheForest = await home(tx, viewer.id, { addressLine1: "1 Forest Road", city: "Acton", lat: 34.35, lng: -118.05, price: DEAR, zip: "93510" });
    expect((await found(viewer, `home=${inTheForest}`)).fit).toEqual(["Ann"]);
  }));

  it("is where a home in it lies, with and without a position", () => alone(async (tx) => {
    const val = await wants(tx, "Val Region", ["san-fernando-valley"]);
    await wants(tx, "Bay South", ["south-bay"]);
    const viewer = await approvedSeller(tx);
    const inEncino = await home(tx, viewer.id, { addressLine1: "4601 Woodley Ave", city: "Encino", lat: 34.1543, lng: -118.4838, price: DEAR, zip: "91436" });
    const byZip = await home(tx, viewer.id, { addressLine1: "4611 Woodley Ave", city: "Encino", lat: null, lng: null, price: DEAR, zip: "91436" });
    for (const id of [inEncino, byZip]) expect((await found(viewer, `home=${id}`)).fit, id).toEqual(["Val"]);
    const other = await wants(tx, "Enzo Encino", ["encino"]);
    const alike = await similarBuyers(viewer, val.profileId);
    expect(alike!.map(({ id }) => id)).toContain(other.profileId);
  }));
});

it("the two sides of a border are one place only when half of the smaller one lies in the other", async () => {
  const [row] = await prisma.$queryRaw<{ share: number }[]>`
    SELECT same.share FROM public.service_area_overlaps same JOIN public.service_areas one ON one.id = same.area_id AND one.slug = 'eastside-la'
    JOIN public.service_areas other ON other.id = same.other_id AND other.slug = 'central-la'`;
  expect(row?.share ?? 0).toBeLessThan(SAME_PLACE);
});

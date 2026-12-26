import { describe, expect, it } from "vitest";
import { areaCatalogue } from "../../../../../../server/areas/catalogue";
import { outlineOf, type Outline } from "../../../../../../server/areas/outline";
import { undone } from "../../../../../../server/test/database";
import { GET } from "./route";

const ask = (slug: string, version: string) => GET(new Request("http://localhost:3004"), { params: Promise.resolve({ slug, version }) });

describe("the outline of a place", () => {
  it("is asked for once and then kept, small enough for a phone, and one shape where the county has parts that touch", () => undone(async () => {
    const { bySlug } = await areaCatalogue();
    const read = async (slug: string) => {
      const response = await ask(slug, bySlug.get(slug)!.shape!);
      expect([response.status, response.headers.get("cache-control")]).toEqual([200, "public, max-age=31536000, s-maxage=31536000, immutable"]);
      const text = await response.text();
      return { kilobytes: text.length / 1_024, outline: JSON.parse(text) as Outline };
    };
    const [city, encino] = [await read("los-angeles"), await read("encino")];
    expect(city.outline.type).toBe("MultiPolygon");
    expect(city.kilobytes).toBeLessThan(80);
    expect(encino.outline.coordinates).toHaveLength(1);
    const [west, south, east, north] = bySlug.get("encino")!.box;
    for (const [lng, lat] of encino.outline.coordinates[0]![0]!) expect([lng >= west - 0.001, lng <= east + 0.001, lat >= south - 0.001, lat <= north + 0.001]).toEqual([true, true, true, true]);
    // The database draws each one once, however often and at whatever moment it is asked for.
    const version = bySlug.get("los-angeles-county")!.shape!;
    expect(outlineOf("los-angeles-county", version)).toBe(outlineOf("los-angeles-county", version));
    expect(await outlineOf("los-angeles-county", version)).toMatch(/^{"type":"MultiPolygon"/);
  }));

  it("does not exist for another version, another place or nonsense, and nobody keeps that answer", () => undone(async () => {
    for (const [slug, version] of [["encino", "000000000000"], ["atlantis", "0123456789ab"], ["encino", "%' OR true"], ["../x", "0123456789ab"]] as const) {
      const response = await ask(slug, version);
      expect([response.status, response.headers.get("cache-control")]).toEqual([404, expect.stringContaining("no-store")]);
    }
  }));
});

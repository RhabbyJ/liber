import { afterEach, describe, expect, it, vi } from "vitest";
import { areaCatalogue } from "../../../../server/areas/catalogue";
import { undone } from "../../../../server/test/database";
import { GET } from "./route";

const ask = (of: string) => GET(new Request(`http://localhost:3004/api/areas/picture?of=${encodeURIComponent(of)}`));

describe("the picture of the places a buyer wants", () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it("leads to Mapbox for every place and for the largest five together, in an address Mapbox takes", () => undone(async () => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    const { areas } = await areaCatalogue();
    const lengths = new Map<string, number>();
    for (const { slug } of areas) {
      const response = await ask(slug);
      expect([slug, response.status, response.headers.get("cache-control")]).toEqual([slug, 307, "public, max-age=86400, s-maxage=604800"]);
      const address = response.headers.get("location")!;
      expect(address).toMatch(/^https:\/\/api\.mapbox\.com\/styles\/v1\/mapbox\/satellite-v9\/static\/path-/);
      lengths.set(slug, address.length);
    }
    const longest = [...lengths].sort((one, other) => other[1] - one[1]).slice(0, 5).map(([slug]) => slug);
    const response = await ask(longest.join(","));
    expect(response.status).toBe(307);
    // Mapbox takes 8,192 letters.
    expect(response.headers.get("location")!.length).toBeLessThan(8_000);
  }));

  it("does not exist for an unknown place, for more than a buyer can name, or without a key, and nobody keeps that answer", () => undone(async () => {
    const none = async (of: string) => {
      const response = await ask(of);
      expect([of, response.status, response.headers.get("cache-control")]).toEqual([of, 404, expect.stringContaining("no-store")]);
    };
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    for (const of of ["", "atlantis", "pasadena,atlantis", "../x", "pasadena,altadena,burbank,glendale,venice,malibu"]) await none(of);
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
    await none("pasadena");
  }));
});

import { describe, expect, it } from "vitest";
import { aerialPicture, areaPicture, polyline } from "./area-picture";
import type { LngLat } from "./map-projection";

describe("the picture on a buyer's card", () => {
  it("has one address for the same places in any order, and none without a place", () => {
    const [pasadena, altadena] = [{ slug: "pasadena" }, { slug: "altadena" }];
    expect(areaPicture([pasadena, altadena])).toBe("/api/areas/picture?of=altadena,pasadena");
    expect(areaPicture([altadena, pasadena])).toBe(areaPicture([pasadena, altadena]));
    expect(areaPicture([])).toBeNull();
  });

  it("writes a line the way Mapbox and Google read it", () => {
    // The example of the format's own description.
    expect(polyline([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
  });

  it("draws every part of every place, with nothing in the address that would end it early", () => {
    const ring: LngLat[] = [[-118.2, 34.1], [-118.1, 34.1], [-118.1, 34.2], [-118.2, 34.1]];
    const address = new URL(aerialPicture([[ring, ring], [ring]], "pk.test"));
    expect(address.origin).toBe("https://api.mapbox.com");
    expect(address.pathname.match(/path-/g)).toHaveLength(3);
    expect(address.searchParams.get("access_token")).toBe("pk.test");
    expect(address.hash).toBe("");
  });

  it("asks for a larger picture when the places lie far apart", () => {
    const at = (lat: number): LngLat[] => [[-118.2, lat], [-118.1, lat], [-118.1, lat + 0.1], [-118.2, lat]];
    expect(aerialPicture([[at(34)], [at(34.4)]], "pk.test")).toContain("/auto/800x336?padding=96,88,32,88&");
    expect(aerialPicture([[at(33.8)], [at(34.6)]], "pk.test")).toContain("/auto/1200x504?padding=144,132,48,132&");
  });
});

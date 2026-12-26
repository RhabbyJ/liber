import { afterEach, describe, expect, it, vi } from "vitest";
import { directionsHref, mapHref, streetPicture } from "./home-map";

afterEach(() => { vi.unstubAllEnvs(); });

const home = { address: "1248 Sample Grove #4", city: "Pasadena", state: "CA", zip: "91104" };

describe("where a home is", () => {
  it("hands the whole address to the map app, and nothing without a street", () => {
    expect(mapHref(home)).toBe("https://www.google.com/maps/search/?api=1&query=1248%20Sample%20Grove%20%234%2C%20Pasadena%2C%20CA%2091104");
    expect(directionsHref(home)).toBe("https://www.google.com/maps/dir/?api=1&destination=1248%20Sample%20Grove%20%234%2C%20Pasadena%2C%20CA%2091104");
    expect([mapHref({ ...home, address: null }), directionsHref({ ...home, address: null })]).toEqual([null, null]);
  });

  it("draws the streets around it, or nothing without a key", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
    expect(streetPicture([-118.1445, 34.1478], { height: 320, width: 800 })).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    expect(streetPicture([-118.1445, 34.1478], { height: 320, width: 800 }))
      .toBe("https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/pin-l+78c457(-118.144500,34.147800)/-118.144500,34.147800,14.5,0/800x320@2x?access_token=pk.test");
  });
});

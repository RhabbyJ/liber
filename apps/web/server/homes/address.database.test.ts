import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { undone } from "../test/database";
import { findAddresses, isCountyZip } from "./address";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** An answer the way the lookup gives it. */
const feature = (name: string, city: string, zip: string, [lat, lng]: [number, number], region = "CA") => ({
  properties: {
    context: { address: { address_number: name.split(" ")[0], street_name: name.split(" ").slice(1).join(" ") }, place: { name: city }, postcode: { name: zip }, region: { region_code: region } },
    coordinates: { latitude: lat, longitude: lng }, feature_type: "address", name,
  },
});
const PASADENA = feature("1248 North Lake Avenue", "Pasadena", "91104", [34.1684, -118.129]);
const DOWNTOWN = feature("100 South Main Street", "Los Angeles", "90012", [34.0517, -118.2437]);
const ANAHEIM = feature("100 Main Street", "Anaheim", "92805", [33.8353, -117.9145]);
const MOUNT_WILSON = feature("100 Mount Wilson Red Box Road", "Mount Wilson", "91023", [34.2239, -118.0617]);

let asked: URL[];
let answer: () => Response | Promise<Response>;
const says = (...features: unknown[]) => { answer = () => Response.json({ features }); };

beforeEach(() => {
  asked = [];
  vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
  vi.stubGlobal("fetch", async (address: string) => { asked.push(new URL(address)); return answer(); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("looking up an address", () => {
  it("finds homes of the county only, written the usual way and each once", () => undone(async () => {
    says(PASADENA, ANAHEIM, PASADENA, feature("5 Elm Street", "Reno", "89501", [34.1684, -118.129], "NV"), { properties: { name: "Lake Avenue" } });
    expect(await findAddresses("1248 n lake")).toEqual([
      { city: "Pasadena", label: "1248 N Lake Ave, Pasadena, CA 91104", lat: 34.1684, line1: "1248 N Lake Ave", lng: -118.129, zip: "91104" },
    ]);
    const [west, south, east, north] = asked[0]!.searchParams.get("bbox")!.split(",").map(Number) as [number, number, number, number];
    expect([west < -118.9, south < 33.4, east > -117.7, north > 34.8]).toEqual([true, true, true, true]);
    expect(asked[0]!.searchParams.get("permanent")).toBe("false");
  }));

  it("asks once for the same text, again after a failure, and says when a position is kept", () => undone(async () => {
    answer = () => new Response("no", { status: 500 });
    await expect(findAddresses("1249 N Lake Ave")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    says(PASADENA);
    await Promise.all([findAddresses("1249 N Lake Ave"), findAddresses(" 1249 n  lake ave ")]);
    expect(asked).toHaveLength(2);
    await findAddresses("1249 N Lake Ave", { keep: true });
    expect(asked.map(({ searchParams }) => searchParams.get("permanent"))).toEqual(["false", "false", "true"]);
  }));

  it("costs nothing for what is no address or has a ZIP code of another county", () => undone(async () => {
    for (const text of ["", "Pasadena", "1200", "100 Main St, San Diego, CA 92101"]) expect(await findAddresses(text)).toEqual([]);
    expect(asked).toEqual([]);
    expect([await isCountyZip("91104"), await isCountyZip("90290"), await isCountyZip("92805")]).toEqual([true, true, false]);
  }));

  it("never offers a home here for an address somewhere else", () => undone(async () => {
    says(DOWNTOWN, MOUNT_WILSON);
    expect(await findAddresses("100 Main St, San Diego")).toEqual([]);
    expect(await findAddresses("100 Main St, Santa Ana")).toEqual([]);
    // Mount Wilson is not in the list, but it lies in the county.
    expect((await findAddresses("100 Mount Wilson Red Box Rd, Mount Wilson")).map(({ city }) => city)).toEqual(["Mount Wilson"]);
    expect((await findAddresses("100 S Main St, Silver Lake")).map(({ city }) => city)).toEqual(["Los Angeles", "Mount Wilson"]);
    says(PASADENA);
    expect(await findAddresses("1248 N Lake Ave, Pasedena")).toHaveLength(1);
  }));

  it("says so when it is not set up, and prefers a key of its own to the one of the map", () => undone(async () => {
    says(PASADENA);
    vi.stubEnv("MAPBOX_LOOKUP_TOKEN", "");
    await findAddresses("77 Nowhere Street");
    vi.stubEnv("MAPBOX_LOOKUP_TOKEN", "sk.lookups");
    await findAddresses("78 Nowhere Street");
    expect(asked.map(({ searchParams }) => searchParams.get("access_token"))).toEqual(["pk.test", "sk.lookups"]);
    vi.stubEnv("MAPBOX_LOOKUP_TOKEN", "");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
    await expect(findAddresses("79 Nowhere Street")).rejects.toMatchObject({ code: "UNAVAILABLE" });
  }));
});

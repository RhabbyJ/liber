import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { undone } from "../../../../server/test/database";
import { POST } from "./route";

const address = (name: string, city: string, zip: string, [latitude, longitude]: [number, number]) => ({
  properties: {
    context: { address: { address_number: name.split(" ")[0], street_name: name.split(" ").slice(1).join(" ") }, place: { name: city }, postcode: { name: zip }, region: { region_code: "CA" } },
    coordinates: { latitude, longitude }, feature_type: "address", name,
  },
});
const send = (body: object, { ip = "203.0.113.7", origin = "http://localhost:3004" } = {}) => POST(new NextRequest("http://localhost:3004/api/search/place", {
  body: JSON.stringify(body), headers: { "content-type": "application/json", host: "localhost:3004", origin, "x-vercel-forwarded-for": ip }, method: "POST",
}));
const ask = (text: string, from?: Parameters<typeof send>[1]) => send({ text }, from);

beforeEach(() => { vi.stubEnv("VERCEL", "1"); vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test"); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("the place of a street address", () => {
  it("is the neighborhood, otherwise the ZIP code, and nothing is guessed", () => undone(async () => {
    const answers = [address("1200 Abbot Kinney Blvd", "Los Angeles", "90291", [33.9908, -118.4652])];
    vi.stubGlobal("fetch", async () => Response.json({ features: answers.splice(0, 1) }));
    expect(await (await ask("1200 Abbot Kinney Blvd, Venice")).json()).toEqual({ address: "1200 Abbot Kinney Blvd", area: { name: "Venice", slug: "venice" } });
    answers.push(address("2200 Huntington Dr", "San Marino", "91108", [34.1212, -118.1102]));
    expect(await (await ask("2200 Huntington Dr")).json()).toMatchObject({ area: { name: "91108" } });
    const unknown = await ask("1 Nowhere St");
    expect([unknown.status, await unknown.json()]).toMatchObject([404, { error: "We don't know “1 Nowhere St”. Try a city, a ZIP code or a full address." }]);
  }));

  it("of a position is what people call it, asks nobody else, and ends at the county", () => undone(async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("A position needs no lookup."); });
    const at = async (lat: number, lng: number) => (await send({ at: { lat, lng } })).json();
    expect(await at(33.991, -118.465)).toEqual({ area: { name: "Venice", slug: "venice" } });
    expect(await at(34.148, -118.144)).toEqual({ area: { name: "Pasadena", slug: "pasadena" } });
    expect(await at(37.775, -122.419)).toMatchObject({ error: "You seem to be outside Los Angeles County. Type a place there to see its buyers." });
    expect((await send({ at: { lat: 91, lng: 0 } })).status).toBe(400);
  }));

  it("is told to this site only, and to one address a limited number of times", () => undone(async () => {
    vi.stubGlobal("fetch", async () => Response.json({ features: [] }));
    expect((await ask("1 Main St", { origin: "https://example.com" })).status).toBe(403);
    expect((await ask("")).status).toBe(400);
    const statuses = [];
    for (let count = 0; count < 16; count += 1) statuses.push((await ask("Somewhere", { ip: "203.0.113.9" })).status);
    expect(statuses).toEqual([...Array<number>(15).fill(404), 429]);
  }));
});

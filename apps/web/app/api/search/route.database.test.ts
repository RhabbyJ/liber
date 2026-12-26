import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchAnswer } from "../../../lib/search-answer";
import { limitSearches } from "../../../server/search/limits";
import { afterwards, alone, DEAR, QUIET, wants } from "../../../server/search/search.test-helper";
import { as, seller, undone } from "../../../server/test/database";
import { GET } from "./route";

const from = (address: string) => new Headers({ "x-vercel-forwarded-for": address });
const ask = (query: string, headers = from("203.0.113.7")) => GET(new NextRequest(`http://localhost:3004/api/search?${query}`, { headers }));
const answer = async (query: string) => await (await ask(query)).json() as SearchAnswer;

beforeEach(() => vi.stubEnv("VERCEL", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("the search as JSON", () => {
  it("gives guests previews and approved sellers cards, and is never kept by a cache in between", () => alone(async (tx) => {
    const { profileId } = await wants(tx, "Maya Rivera", [QUIET]);
    const response = await ask(`price=${DEAR}`);
    expect([response.status, response.headers.get("cache-control")]).toEqual([200, expect.stringContaining("no-store")]);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ all: 1, cards: null, previews: [{ person: { name: "Maya R." } }] });
    expect(text).not.toContain(profileId);
    const own = await as(await seller(tx), () => ask(`price=${DEAR}`));
    expect(await own.json()).toMatchObject({ cards: [{ id: profileId }], previews: null });
  }));

  it("leaves out the pins when they stay the same, and lists the buyers of one pin", () => alone(async (tx) => {
    await wants(tx, "Ann Test", [QUIET]);
    await wants(tx, "Bob Test", ["avalon"]);
    expect((await answer(`price=${DEAR}`)).pins).toHaveLength(2);
    expect((await answer(`price=${DEAR}&list=1`)).pins).toBeNull();
    expect(await answer(`price=${DEAR}&at=${QUIET}`)).toMatchObject({ pins: null, previews: [{ person: { name: "Ann T." } }], total: 1 });
    // Nonsense stands for no place, not for every place.
    for (const at of ["", "../admin", `${"x,".repeat(9_000)}`]) expect((await answer(`price=${DEAR}&at=${at}`)).total).toBe(0);
  }));

  it("tells a page that was made for somebody else nothing, and counts nothing for whoever is logged in now", () => alone(async (tx) => {
    await wants(tx, "Maya Rivera", [QUIET]);
    const [before, now] = [await seller(tx), await seller(tx)];
    const shown = async () => { await afterwards(); return tx.buyersShown.count({ where: { sellerId: now } }); };
    const send = (madeFor: string) => as(now, () => ask(`price=${DEAR}`, new Headers({ "x-liber-person": madeFor })));
    const refused = await send(before);
    expect([refused.status, await refused.json(), await shown()]).toEqual([409, { code: "OTHER_PERSON", error: expect.any(String) }, 0]);
    // Without a word about it the page has only just been loaded, or was made for a guest and compares the answer.
    for (const madeFor of [now, ""]) expect((await send(madeFor)).status).toBe(200);
    expect(await shown()).toBe(1);
  }));

  it("answers a limited number of times per address, and says when to come back", () => undone(async (tx) => {
    for (let count = 0; count < 299; count += 1) await limitSearches({ headers: from("203.0.113.7"), viewer: null });
    expect((await ask("")).status).toBe(200);
    const refused = await ask("");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ code: "RATE_LIMITED", error: expect.stringMatching(/Try again/) });
    expect((await ask("", from("203.0.113.8"))).status).toBe(200);
    expect((await as(await seller(tx), () => ask(""))).status).toBe(200);
  }));
});

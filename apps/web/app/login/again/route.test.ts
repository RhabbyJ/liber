import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

const get = (path: string, headers: Record<string, string> = {}) => GET(new NextRequest(`https://liber.test/login/again${path}`, { headers }));
const leadsTo = (path: string, cookie = "") => {
  const response = get(path, { ...(cookie ? { cookie } : {}), "sec-fetch-dest": "document" });
  return [response.status, response.headers.get("location"), response.headers.get("cache-control")];
};

describe("logging in again before a page can be shown", () => {
  it("gives Next.js no page, so that it loads this address as a document", () => {
    const response = get("?next=%2Fsaved", { "sec-fetch-dest": "empty" });
    expect([response.status, response.headers.has("location"), response.headers.get("cache-control")]).toEqual([204, false, "private, no-store"]);
  });

  it("leads a document to the login, says why, and keeps where they were going", () => {
    expect(leadsTo("?next=%2Fmessages%3Fwith%3D1")).toEqual([307, "/login?why=ended&next=%2Fmessages%3Fwith%3D1", "private, no-store"]);
    expect(leadsTo("?why=code")).toEqual([307, "/login?why=code", "private, no-store"]);
    // Never away from LiberDoor: the login itself looks at where it leads.
    expect(leadsTo("?next=https%3A%2F%2Fattacker.test")).toEqual([307, "/login?why=ended&next=https%3A%2F%2Fattacker.test", "private, no-store"]);
  });

  it("tells only somebody who was inside before that they have been logged out", () => {
    expect(leadsTo("?why=tab&next=%2Fsaved", "liber-known=somebody")[1]).toBe("/login?why=ended&next=%2Fsaved");
    expect(leadsTo("?why=tab&next=%2Fsaved")[1]).toBe("/login?next=%2Fsaved");
  });
});

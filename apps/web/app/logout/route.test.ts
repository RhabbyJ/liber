import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ flash: vi.fn(), logOut: vi.fn(), reportError: vi.fn() }));
vi.mock("../../server/account/door", () => ({ logOut: mocks.logOut }));
vi.mock("../../server/core/flash", () => ({ flash: mocks.flash }));
vi.mock("../../server/core/report", () => ({ reportError: mocks.reportError }));
import { GET, POST } from "./route";

const HERE = { origin: "https://liber.test" };
const post = (headers: Record<string, string>, fields?: Record<string, string>) => POST(new NextRequest("https://liber.test/logout", {
  body: fields && new URLSearchParams(fields), headers, method: "POST",
}));

describe("logging out", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.logOut.mockResolvedValue(undefined);
  });

  it.each([{}, { origin: "https://attacker.test" }, { origin: "https://liber.test", "sec-fetch-site": "same-site" }])("does nothing for another site: %j", async (headers) => {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(403);
    expect(response.headers.has("clear-site-data")).toBe(false);
    expect(mocks.logOut).not.toHaveBeenCalled();
  });

  it("empties what the browser kept, and leaves other cookies alone", async () => {
    const response = await post({ cookie: "sb-test-auth-token.0=fixture; preferred-view=map", ...HERE });
    expect(mocks.logOut).toHaveBeenCalledOnce();
    expect([response.status, response.headers.get("location")]).toEqual([303, "https://liber.test/"]);
    expect(response.headers.get("clear-site-data")).toBe('"storage"');
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.cookies.get("sb-test-auth-token.0")?.value).toBe("");
    expect(response.cookies.has("preferred-view")).toBe(false);
    expect(mocks.flash).toHaveBeenCalledExactlyOnceWith("You're logged out.");
  });

  it("takes the session away also when nobody could be asked", async () => {
    mocks.logOut.mockRejectedValue(new Error("away"));
    const response = await post({ cookie: "sb-test-auth-token=fixture", ...HERE });
    expect(response.status).toBe(303);
    expect(response.cookies.get("sb-test-auth-token")?.value).toBe("");
    expect(mocks.reportError).toHaveBeenCalledOnce();
  });

  it("leads somebody with another account to the login, and from there to a page of ours only", async () => {
    const leads = async (next: string) => (await post(HERE, { next })).headers.get("location");
    expect(await leads("/buyer/invites/abc?from=mail")).toBe("https://liber.test/login?next=%2Fbuyer%2Finvites%2Fabc%3Ffrom%3Dmail");
    expect(mocks.flash).not.toHaveBeenCalled();
    for (const next of ["https://attacker.test", "//attacker.test", "/\\attacker.test", ""]) expect(await leads(next)).toBe("https://liber.test/");
  });

  it("logs nobody out when its address is only opened", () => {
    const response = GET(new NextRequest("https://liber.test/logout"));
    expect([response.status, response.headers.get("location")]).toEqual([307, "https://liber.test/"]);
    expect(mocks.logOut).not.toHaveBeenCalled();
  });
});

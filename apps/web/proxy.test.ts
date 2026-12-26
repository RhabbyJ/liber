import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch as runsBefore } from "next/experimental/testing/server";
import { NextRequest } from "next/server";

const { createServerClient, getClaims } = vi.hoisted(() => ({
  createServerClient: vi.fn(), getClaims: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient }));
import { config, proxy } from "./proxy";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  createServerClient.mockReturnValue({ auth: { getClaims } });
  getClaims.mockResolvedValue({ data: null, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("page security boundary", () => {
  it("replaces supplied CSP and nonce with a fresh rendering nonce on each request", async () => {
    const first = await proxy(new NextRequest("https://liber.test/login", {
      headers: { "x-nonce": "attacker", "Content-Security-Policy": "script-src 'unsafe-inline'" },
    }));
    const second = await proxy(new NextRequest("https://liber.test/login"));
    const csp = first.headers.get("Content-Security-Policy")!;
    const scriptPolicy = csp.split(";").find((part) => part.trim().startsWith("script-src"))!;
    expect(scriptPolicy).toContain("'nonce-");
    expect(scriptPolicy).toContain("'strict-dynamic'");
    expect(scriptPolicy).not.toMatch(/unsafe-inline|unsafe-eval|attacker/);
    expect(second.headers.get("Content-Security-Policy")).not.toBe(csp);
    expect(csp).toContain("upgrade-insecure-requests");
    expect((await proxy(new NextRequest("http://localhost:3005/login"))).headers.get("Content-Security-Policy")).not.toContain("upgrade-insecure-requests");
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(first.headers.get("x-middleware-request-x-nonce")).not.toBe("attacker");
    expect(first.headers.get("Cache-Control")).toBe("private, no-store");
    expect(first.headers.has("X-Robots-Tag")).toBe(false);
  });

  it("preserves refreshed or cleared Auth cookies when redirecting anonymous private pages", async () => {
    createServerClient.mockImplementation((_url, _key, options) => ({ auth: { getClaims: async () => {
      options.cookies.setAll([{ name: "sb-test-auth-token", value: "", options: { maxAge: 0 } }]);
      return { data: null, error: null };
    } } }));
    const response = await proxy(new NextRequest("https://liber.test/messages"));
    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe("https://liber.test/login?next=%2Fmessages");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(response.cookies.get("sb-test-auth-token")?.value).toBe("");
    expect(response.headers.get("Content-Security-Policy")).toContain("'nonce-");
  });

  it("comes back to the exact address, and lets nobody in or out while Supabase is away", async () => {
    const response = await proxy(new NextRequest("https://liber.test/seller/invites?status=waiting&_rsc=1x"));
    expect(response.headers.get("Location")).toBe("https://liber.test/login?next=%2Fseller%2Finvites%3Fstatus%3Dwaiting");
    // A link in an open page asks for data only. The page that is open was somebody's, so everything is loaded anew.
    const link = await proxy(new NextRequest("https://liber.test/seller/invites?status=waiting&_rsc=1x", { headers: { "sec-fetch-dest": "empty" } }));
    expect(link.headers.get("Location")).toBe("https://liber.test/login/again?why=tab&next=%2Fseller%2Finvites%3Fstatus%3Dwaiting");
    getClaims.mockResolvedValue({ data: null, error: { name: "AuthRetryableFetchError", status: 0 } });
    const outage = await proxy(new NextRequest("https://liber.test/messages"));
    expect(outage.headers.has("Location")).toBe(false);
    getClaims.mockResolvedValue({ data: { claims: { sub: "someone" } }, error: null });
    expect((await proxy(new NextRequest("https://liber.test/messages"))).headers.has("Location")).toBe(false);
  });

  it("lets a server action say itself that the session has ended, and sends a plain form to the login page", async () => {
    const post = (headers: Record<string, string>) => proxy(new NextRequest("https://liber.test/buyer/profile", { headers, method: "POST" }));
    const action = await post({ "next-action": "40a1" });
    expect(action.headers.has("Location")).toBe(false);
    expect(action.headers.get("x-middleware-next")).toBe("1");
    const form = await post({});
    expect(form.status).toBe(303);
    expect(form.headers.get("Location")).toBe("https://liber.test/login?next=%2Fbuyer%2Fprofile");
  });

  it.each([
    ["/seller/properties/[propertyId]/edit", "/seller/properties/propertyId/edit"],
    ["/(.)seller/invite/%5BbuyerProfileId%5D", "/seller/invite/buyerProfileId"],
    ["/admin/[[...rest]]", "/admin/rest"],
  ])("finds the page for an action that Next.js hands on as %s", async (from, to) => {
    const post = (headers: Record<string, string>) => proxy(new NextRequest(`https://liber.test${from}`, { headers, method: "POST" }));
    const handedOn = await post({ "next-action": "40a1", "x-action-forwarded": "1" });
    expect(handedOn.headers.get("x-middleware-rewrite")).toBe(`https://liber.test${to}`);
    expect(handedOn.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
    expect(handedOn.headers.get("Content-Security-Policy")).toContain("'nonce-");
    // Only then: a form or a visitor with such an address gets what everybody gets.
    for (const name of ["next-action", "x-action-forwarded"]) expect((await post({ [name]: "1" })).headers.has("x-middleware-rewrite")).toBe(false);
  });

  it("runs before every page, also one whose address ends like a picture, and before none of our files", () => {
    const before = (url: string) => runsBefore({ config, nextConfig: {}, url });
    for (const page of ["/", "/account", "/account.png", "/buyers/7c4e.webp", "/admin/people/7c4e.svg", "/messages/7c4e.ico", "/icon.svg/x", "/seller/images/x"]) expect(before(page), page).toBe(true);
    for (const file of ["/_next/static/chunks/a.js", "/_next/image?url=%2Fa.webp&w=640&q=75", "/images/homes/house-1.webp", "/favicon.ico", "/icon.svg?icon.1f.svg", "/sitemap.xml"]) expect(before(file), file).toBe(false);
  });

  it("does not contact Auth or emit personalized cookies on API requests", async () => {
    const response = await proxy(new NextRequest("https://liber.test/api/service-areas/search?q=Los"));
    expect(createServerClient).not.toHaveBeenCalled();
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.has("Cache-Control")).toBe(false);
  });
});

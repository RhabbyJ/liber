import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "./robots";

afterEach(() => vi.unstubAllEnvs());

describe("robots.txt", () => {
  const live = () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SITE_URL", "https://liber.example");
  };

  it("keeps crawlers out of everything about people and homes", () => {
    live();
    const { rules, sitemap } = robots();
    const { allow, disallow } = [rules].flat()[0]!;
    expect(allow).toEqual(["/", "/how-it-works", "/login", "/pricing", "/privacy", "/signup", "/terms"]);
    for (const address of ["/account", "/admin", "/api", "/auth", "/buyer", "/buyers", "/messages", "/negotiations", "/notifications", "/saved", "/seller", "/tours"]) expect(disallow).toContain(address);
    expect(sitemap).toBe("https://liber.example/sitemap.xml");
  });

  it("keeps them out of all of it while the team tests", () => {
    live();
    vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");
    expect(robots()).toEqual({ rules: { disallow: "/", userAgent: "*" } });
  });

  it("never guesses the address of the sitemap", () => {
    live();
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://public-fallback.example");
    expect(robots().sitemap).toBeUndefined();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";

afterEach(() => vi.unstubAllEnvs());

function live() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("SITE_URL", "https://liber.example");
}

describe("sitemap", () => {
  it("lists only pages that crawlers may open", () => {
    live();
    const { allow } = [robots().rules].flat()[0]!;
    const paths = sitemap().map(({ url }) => new URL(url).pathname);
    expect(paths).toContain("/how-it-works");
    for (const path of paths) expect(allow).toContain(path);
  });

  it("is empty while the team tests", () => {
    live();
    vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");
    expect(sitemap()).toEqual([]);
  });

  it("never guesses our address", () => {
    live();
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://public-fallback.example");
    expect(sitemap()).toEqual([]);
  });
});

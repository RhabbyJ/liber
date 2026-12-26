import { afterEach, describe, expect, it, vi } from "vitest";
import { confidentialDocumentAccessEnabled, requireConfidentialDocumentAccess } from "./document-access";

afterEach(() => vi.unstubAllEnvs());

const testing = { LIBER_PRODUCTION_TESTING_MODE: "enabled-until-launch" };
const built = { NODE_ENV: "production" };

describe("private documents, which nothing checks for malware yet", () => {
  it.each([
    {}, built, { ...built, SITE_URL: "" }, { ...built, SITE_URL: "https://liber.example" }, { ...built, SITE_URL: "https://localhost.example" },
    { ...built, LIBER_PRODUCTION_TESTING_MODE: "true" }, { ...built, VERCEL_ENV: "production" }, { ...built, VERCEL_ENV: "preview" },
    { ...built, SITE_URL: "http://localhost:3000", VERCEL: "1" }, { NODE_ENV: "test", VERCEL_ENV: "production" },
  ])("stay closed on a site for the public: %j", (env) => {
    expect(confidentialDocumentAccessEnabled(env)).toBe(false);
  });

  it.each([
    { NODE_ENV: "development" }, { NODE_ENV: "test" }, { ...built, SITE_URL: "http://127.0.0.1:3005" }, { ...built, SITE_URL: "http://localhost:3005" },
    { ...built, ...testing, VERCEL_ENV: "production" },
  ])("open on a developer's computer and while only the team tests: %j", (env) => {
    expect(confidentialDocumentAccessEnabled(env)).toBe(true);
  });

  it("are refused in words, as something that may come back", () => {
    expect(() => requireConfidentialDocumentAccess()).not.toThrow();
    vi.stubEnv("VERCEL_ENV", "production");
    expect(() => requireConfidentialDocumentAccess()).toThrow(expect.objectContaining({ code: "UNAVAILABLE", status: 503 }));
  });
});

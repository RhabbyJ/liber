import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIpFromHeaders } from "./rate-limit";

describe("the address of a visitor", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not let direct requests choose arbitrary IP buckets", () => {
    vi.stubEnv("VERCEL", "");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.8" }))).toBe("unknown-ip");
  });

  it("prefers the Vercel-controlled address over an additional proxy chain", () => {
    vi.stubEnv("VERCEL", "1");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.7, 203.0.113.8", "x-vercel-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
  });

  it.each(["arbitrary-bucket", "203.0.113.7, 203.0.113.8", "203.0.113.7:80", "a".repeat(500)])("does not mint buckets for malformed IP %j", (value) => {
    vi.stubEnv("VERCEL", "1");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": value }))).toBe("unknown-ip");
  });

  it("counts a whole IPv6 network as one visitor, however it is written", () => {
    vi.stubEnv("VERCEL", "1");
    const from = (address: string) => clientIpFromHeaders(new Headers({ "x-forwarded-for": address }));
    for (const same of ["2001:0DB8:0000:0000:0000:0000:0000:0001", "2001:db8::1", "2001:db8::a:b:c:d"]) expect(from(same)).toBe("2001:db8:0:0::/64");
    expect(from("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(from("::1")).toBe("0:0:0:0::/64");
    expect(from("::ffff:203.0.113.9")).toBe("203.0.113.9");
  });
});

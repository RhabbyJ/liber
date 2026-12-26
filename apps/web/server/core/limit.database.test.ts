import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { undone } from "../test/database";
import { count, limit } from "./limit";

afterEach(() => vi.unstubAllEnvs());

describe("limits", () => {
  it("count per person and thing, refuse with the time to wait, and store no identity", () => undone(async (tx) => {
    const rule = { max: 2, name: "test-rule", per: 60 };
    const [one, two] = [randomUUID(), randomUUID()];
    await limit(rule, one);
    await limit(rule, one);
    await expect(limit(rule, one)).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfter: expect.any(Number) });
    expect(await count(rule, two)).toMatchObject({ allowed: true });
    expect(await count({ ...rule, name: "another-rule" }, one)).toMatchObject({ allowed: true });
    const rows = await tx.$queryRaw<object[]>`SELECT namespace, key_hash, hit_count FROM app_private.rate_limit_buckets WHERE namespace IN ('test-rule', 'another-rule')`;
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows)).not.toContain(one);
  }));

  it("begin anew when the window is over, or when the rule has another one", () => undone(async (tx) => {
    const rule = { max: 1, name: "test-rule", per: 60 };
    const who = randomUUID();
    expect(await count(rule, who)).toEqual({ allowed: true, retryAfter: 0 });
    expect(await count(rule, who)).toMatchObject({ allowed: false });
    expect(await count({ ...rule, per: 120 }, who)).toEqual({ allowed: true, retryAfter: 0 });
    const { retryAfter } = await count({ ...rule, per: 120 }, who);
    expect(retryAfter).toBeGreaterThan(100);
    await tx.$executeRaw`UPDATE app_private.rate_limit_buckets SET expires_at = now() - interval '1 second' WHERE namespace = 'test-rule'`;
    expect(await count({ ...rule, per: 120 }, who)).toEqual({ allowed: true, retryAfter: 0 });
    expect(await count({ ...rule, per: 120 }, who)).toMatchObject({ allowed: false });
  }));

  it("do not work with a weak secret", () => undone(async () => {
    vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", "short");
    await expect(count({ max: 1, name: "test-rule", per: 1 }, "x")).rejects.toThrow("AUTH_RATE_LIMIT_PEPPER");
  }));
});

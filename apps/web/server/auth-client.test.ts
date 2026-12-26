import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authOf, fetchBegunWithin, isAuthOutage, passingAuthOf } from "./auth-client";

const [SECRET, PUBLIC] = ["sb_secret_test", "sb_publishable_test"];
const token = (sub: string) => ["{}", JSON.stringify({ exp: Date.now() / 1_000 + 3_600, sub }), ""].map((part) => Buffer.from(part).toString("base64url")).join(".");
const session = { access_token: token("maya"), expires_in: 3_600, refresh_token: "again", token_type: "bearer", user: { id: "maya" } };

const asked: { headers: Headers; path: string }[] = [];
beforeEach(() => {
  asked.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", PUBLIC);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SECRET);
  vi.stubEnv("VERCEL", "1");
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    asked.push({ headers: new Headers(init.headers), path: new URL(input).pathname.replace("/auth/v1", "") });
    return Response.json(session);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const from = (address: string) => new Headers({ "x-vercel-forwarded-for": address });
const noCookies = { getAll: () => [], setAll: () => undefined };

describe("asking Supabase Auth", () => {
  it.each([["in somebody's browser", () => authOf(from("203.0.113.7"), noCookies)!], ["in passing", () => passingAuthOf(from("203.0.113.7"))!]])(
    "%s: with the key its bot check lets pass, and for the visitor", async (_, open) => {
      const auth = open();
      await auth.signInWithPassword({ email: "maya@liber.test", password: "seven green doors" });
      await auth.signOut({ scope: "local" });
      expect(asked.map(({ path }) => path)).toEqual(["/token", "/logout"]);
      for (const { headers } of asked) expect([headers.get("apikey"), headers.get("sb-forwarded-for")]).toEqual([SECRET, "203.0.113.7"]);
      // Once somebody is in, what they do is asked in their own name.
      expect(asked.map(({ headers }) => headers.get("authorization"))).toEqual([`Bearer ${SECRET}`, `Bearer ${session.access_token}`]);
    },
  );

  it("keeps a session for 60 days after the last visit, where no script can read it, and takes it away at once", async () => {
    const jar = new Map<string, string>();
    const written: { maxAge?: number; value: string }[] = [];
    const auth = authOf(new Headers(), {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (changes) => changes.forEach(({ name, options, value }) => {
        expect(options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax" });
        written.push({ maxAge: options.maxAge, value });
        if (options.maxAge) jar.set(name, value); else jar.delete(name);
      }),
    })!;
    await auth.signInWithPassword({ email: "maya@liber.test", password: "seven green doors" });
    expect(new Set(written.map(({ maxAge }) => maxAge))).toEqual(new Set([60 * 86_400]));
    expect(jar.size).toBeGreaterThan(0);
    await auth.signOut({ scope: "local" });
    expect([written.at(-1), jar.size]).toEqual([{ maxAge: 0, value: "" }, 0]);
  });

  it("counts a whole IPv6 network as one visitor, and says nothing when nobody knows the address", async () => {
    for (const headers of [from("2001:db8:1:2:3:4:5:6"), new Headers()]) await passingAuthOf(headers)!.resetPasswordForEmail("maya@liber.test");
    expect(asked.map(({ headers }) => headers.get("sb-forwarded-for"))).toEqual(["2001:db8:1:2::", null]);
  });

  describe("renewing a session that has ended", () => {
    const refresh = async (answer: () => Response) => {
      vi.stubGlobal("fetch", async () => answer());
      const ended = { ...session, expires_at: 1, expires_in: -1 };
      const setAll = vi.fn();
      const cookies = [{ name: "sb-example-auth-token", value: `base64-${Buffer.from(JSON.stringify(ended)).toString("base64url")}` }];
      const auth = authOf(new Headers(), { getAll: () => cookies, setAll })!;
      return { asking: auth.getClaims(), setAll };
    };
    const refusal = (status: number, code: string) => () => Response.json({ code: status, error_code: code, msg: code }, { status });

    it("is given up after five seconds, and nobody is logged out", async () => {
      vi.useFakeTimers();
      try {
        for (const answer of [refusal(503, "unexpected_failure"), refusal(429, "over_request_rate_limit")]) {
          const { asking, setAll } = await refresh(answer);
          await vi.advanceTimersByTimeAsync(5_000);
          expect(isAuthOutage((await asking).error)).toBe(true);
          expect(setAll).not.toHaveBeenCalled();
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it("ends it when Supabase knows it no longer", async () => {
      const { asking, setAll } = await refresh(refusal(400, "refresh_token_not_found"));
      expect(isAuthOutage((await asking).error)).toBe(false);
      expect(setAll).toHaveBeenCalled();
    });
  });

  it("lets a file take its time once it has begun", async () => {
    const answers = (after: number, takes: number) => vi.stubGlobal("fetch", async (_: string, { signal }: RequestInit) => {
      await new Promise((resolve, reject) => { setTimeout(resolve, after); signal!.addEventListener("abort", () => reject(signal!.reason)); });
      return new Response(new ReadableStream({
        start(controller) {
          setTimeout(() => { controller.enqueue(new TextEncoder().encode("whole")); controller.close(); }, takes);
          signal!.addEventListener("abort", () => controller.error(signal!.reason));
        },
      }));
    });
    answers(0, 80);
    expect(await (await fetchBegunWithin(30)("https://example.com")).text()).toBe("whole");
    answers(10_000, 0);
    await expect(fetchBegunWithin(30)("https://example.com")).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("does not start without the key", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect([authOf(new Headers(), noCookies), passingAuthOf(new Headers())]).toEqual([null, null]);
  });
});

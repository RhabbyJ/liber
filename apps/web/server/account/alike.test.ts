import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@liber/db", () => ({ prisma: {} }));

import { authOf } from "../auth-client";
import { evenly } from "./limits";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

/** The rest is in alike.database.test.ts, whose stand-in for Supabase sets cookies the way this shows. */
describe("the cookies after asking Supabase for a mail", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:9");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  });

  /** The names of the cookies that a browser keeps when Supabase answers like this. */
  async function kept(ask: (auth: NonNullable<ReturnType<typeof authOf>>) => Promise<unknown>, status: number, body: object) {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" }, status }));
    const cookies = new Map<string, string>();
    await ask(authOf(new Headers(), {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (changes) => { for (const { name, options, value } of changes) if (options.maxAge === 0) cookies.delete(name); else cookies.set(name, value); },
    })!);
    return [...cookies.keys()];
  }

  it.each([
    ["signing up", (auth) => auth.signUp({ email: "maya@liber.test", password: "seven green doors" })],
    ["another code", (auth) => auth.resend({ email: "maya@liber.test", type: "signup" })],
    ["a forgotten password", (auth) => auth.resetPasswordForEmail("maya@liber.test")],
  ] as [string, Parameters<typeof kept>[0]][])("are the same whatever it answers: %s", async (_name, ask) => {
    const person = { email: "maya@liber.test", id: "5f0d5cbb-7a0b-4f0e-9a51-0a1d2d3c4b5a" };
    const answers: [number, object][] = [
      [200, { ...person, identities: [{ id: "1" }] }], [200, { ...person, identities: [] }], [200, {}],
      [422, { code: "user_already_exists", message: "User already registered" }], [429, { code: "over_email_send_rate_limit", message: "email rate limit exceeded" }], [500, {}],
    ];
    for (const [status, body] of answers) expect(await kept(ask, status, body), `${status} ${JSON.stringify(body)}`).toEqual([expect.stringMatching(/-code-verifier$/)]);
  });
});

it("an answer that is ready early waits, and a late one does not", async () => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout"] });
  const isOver = vi.fn();
  void evenly(performance.now(), 500).then(isOver);
  await vi.advanceTimersByTimeAsync(499);
  expect(isOver).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(isOver).toHaveBeenCalledOnce();
  await evenly(performance.now() - 501, 500);
});

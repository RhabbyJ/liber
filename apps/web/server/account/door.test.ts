import { afterEach, describe, expect, it, vi } from "vitest";
import { refused, requireAuth } from "./door";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

describe("whether Supabase answers at all", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const cause = () => requireAuth().then(() => "awake", (error: { cause: Error; code: string }) => [error.code, error.cause.message]);

  it("is asked with the key of the server, and the log hears why not", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "an old one");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "secret");
    vi.stubGlobal("fetch", async (_: string, { headers }: { headers: { apikey: string } }) => new Response(null, { status: headers.apikey === "secret" ? 200 : 401 }));
    expect(await cause()).toBe("awake");
    vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
    expect(await cause()).toEqual(["UNAVAILABLE", "Supabase Auth answered 503."]);
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    expect(await cause()).toEqual(["UNAVAILABLE", "fetch failed"]);
  });
});

describe("what Supabase does not take", () => {
  // A form shows the words beside the field they belong to.
  it("is said about the address only where one was typed", async () => {
    for (const code of ["email_address_invalid", "validation_failed"]) {
      expect(await refused({ code }, { doing: "sign up", email: "maya@liber.test" })).toMatchObject({ code: "INVALID", errors: { email: "This address doesn't work. Check it for typos." } });
      expect(await refused({ code }, { doing: "set a new password" })).toMatchObject({ code: "UNAVAILABLE", errors: undefined });
    }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliver, isMadeUp, mailSender, verdict, type Sender } from "./sender";

const mail = { headers: { "List-Unsubscribe": "<https://liber.example/api/unsubscribe?t=x>" }, html: "<p>Hello</p>", subject: "Hello", text: "Hello", to: "maya@people.local" };
const RESEND: Extract<Sender, { kind: "RESEND" }> = { from: "LiberDoor <hello@liber.example>", key: "test-key", kind: "RESEND", origin: "https://liber.example", replyTo: "help@liber.example" };
const answer = (status: number, body: unknown) => {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

beforeEach(() => {
  for (const name of ["LIBER_SUPPORT_EMAIL", "NEXT_PUBLIC_SITE_URL", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "SITE_URL"]) vi.stubEnv(name, undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("who sends the mail", () => {
  it("nobody on a developer's computer, even with a key", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", RESEND.from);
    const fetch = answer(200, {});
    const sender = mailSender();
    expect(sender).toMatchObject({ kind: "PRETEND" });
    expect(await deliver(sender as Extract<Sender, { kind: "PRETEND" }>, mail, "1")).toEqual({ id: "1", state: "SENT" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("nobody in production until everything is set, and it says what is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(mailSender()).toEqual({ kind: "MISSING", missing: ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "SITE_URL"] });
    vi.stubEnv("RESEND_API_KEY", " test-key ");
    vi.stubEnv("SITE_URL", "https://liber.example");
    expect(mailSender()).toEqual({ kind: "MISSING", missing: ["RESEND_FROM_EMAIL"] });
    vi.stubEnv("RESEND_FROM_EMAIL", RESEND.from);
    vi.stubEnv("LIBER_SUPPORT_EMAIL", RESEND.replyTo!);
    expect(mailSender()).toEqual(RESEND);
  });

  // Links in a mail are followed days later, on other devices. A wrong address cannot be taken back.
  it.each(["http://liber.example", "https://user:secret@liber.example", "https://liber.example/app", "liber.example"])("nobody in production with %s as the address of the site", (address) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", RESEND.from);
    vi.stubEnv("SITE_URL", address);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://liber.example");
    expect(mailSender()).toEqual({ kind: "MISSING", missing: ["SITE_URL"] });
  });

  it("nobody to an address that cannot exist", () => {
    for (const address of ["a@liber.test", "a@x.example.com", "a@EXAMPLE.org", "a@b.invalid", "a@localhost"]) expect(isMadeUp(address)).toBe(true);
    for (const address of ["a@gmail.com", "a@myexample.com", "a@test.com", "test@contest.net", "a@example.co"]) expect(isMadeUp(address)).toBe(false);
  });
});

describe("handing a mail to Resend", () => {
  it("sends it whole, under its own key", async () => {
    const fetch = answer(200, { id: "resend-1" });
    expect(await deliver(RESEND, mail, "mail-1:17")).toEqual({ id: "resend-1", state: "SENT" });
    const [address, request] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(address).toBe("https://api.resend.com/emails");
    expect(request).toMatchObject({ headers: { Authorization: "Bearer test-key", "Idempotency-Key": "mail-1:17" }, method: "POST", redirect: "error" });
    expect(JSON.parse(String(request.body))).toEqual({
      from: RESEND.from, headers: mail.headers, html: mail.html, reply_to: RESEND.replyTo, subject: "Hello", text: "Hello", to: [mail.to],
    });
  });

  it("tries again later when nobody answers, or in no known language", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await deliver(RESEND, mail, "1")).toEqual({ reason: "Resend did not answer.", state: "FAILED" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<h1>Bad gateway</h1>", { status: 502 })));
    expect(await deliver(RESEND, mail, "1")).toEqual({ reason: "Resend: error 502", state: "FAILED" });
  });

  it.each([
    [422, "validation_error", "REFUSED"], [400, "validation_error", "REFUSED"], [404, "not_found", "REFUSED"],
    [401, "restricted_api_key", "BLOCKED"], [403, "validation_error", "BLOCKED"], [422, "invalid_from_address", "BLOCKED"],
    [429, "daily_quota_exceeded", "BLOCKED"], [429, "monthly_quota_exceeded", "BLOCKED"], [429, "rate_limit_exceeded", "BUSY"],
    [500, "application_error", "FAILED"], [503, "", "FAILED"], [408, "", "FAILED"], [409, "concurrent_idempotent_requests", "FAILED"],
    // It went through before, and only the answer was lost.
    [409, "invalid_idempotent_request", "SENT"],
  ])("takes %i %s for %s", (status, name, state) => {
    expect(verdict(status, name, "Something").state).toBe(state);
  });

  it("keeps addresses and keys out of the reason", () => {
    expect(verdict(422, "validation_error", "Invalid `to` field: maya@people.local with re_1234567890abc.")).toEqual({
      reason: "Resend: Invalid `to` field: [email] with [token].", state: "REFUSED",
    });
  });
});

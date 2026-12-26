import { afterEach, expect, it, vi } from "vitest";

vi.mock("./lib/second-click", () => ({ leaveOutSecondHalves: vi.fn() }));
vi.mock("./lib/translated-page", () => ({ mendTranslatedPages: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("gives up an action that gets no answer, and nothing else", async () => {
  const sent = vi.fn(async (_: string, init?: RequestInit) => new Response(String(Boolean(init?.signal))));
  const page = { addEventListener: vi.fn(), fetch: sent as unknown as typeof fetch };
  vi.stubGlobal("window", page);
  const timeout = vi.spyOn(AbortSignal, "timeout");
  await import("./instrumentation-client");
  const asked = async (init?: RequestInit) => (await page.fetch("/messages", init)).text();
  expect(await asked({ headers: { "next-action": "abc" }, method: "POST" })).toBe("true");
  expect(timeout.mock.calls).toEqual([[30_000]]);
  expect([await asked({ method: "POST" }), await asked(), sent.mock.calls.length]).toEqual(["false", "false", 3]);

  sent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await expect(asked({ headers: { "next-action": "abc" }, method: "POST" })).rejects.toMatchObject({ name: "AbortError" });
});

import { NextRequest } from "next/server";
import { choices, optionalText } from "@liber/validators";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const mocks = vi.hoisted(() => ({ consume: vi.fn(), getSessionUser: vi.fn(), transaction: vi.fn() }));
vi.mock("../session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@liber/db", () => ({ prisma: { $queryRaw: async (_text: unknown, name: string, _who: string, max: number, per: number) => [mocks.consume(name, max, per)], $transaction: mocks.transaction } }));

import { action } from "./action";
import { inTransaction, isConflict, isUniqueViolation } from "./db";
import { AppError, conflict, waitText } from "./errors";
import { formObject, parseInput } from "./input";
import { asOutage } from "./outage";
import { route } from "./route";

const seller = { id: "seller-1", roles: ["SELLER"] };
const form = (values: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) for (const one of [value].flat()) data.append(name, one);
  return data;
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSessionUser.mockResolvedValue(seller);
  vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", "x".repeat(32));
  mocks.consume.mockReturnValue({ allowed: true, retryAfter: 0 });
});

describe("form input", () => {
  const schema = z.object({
    features: z.array(z.string()).max(3),
    name: z.string().trim().min(1, "Enter a name."),
    price: z.coerce.number({ error: "Enter a price." }).min(1, "Enter a price.").optional(),
  }).refine((value) => value.name !== "taken", { error: "Pick another name.", path: ["name"] });

  it("keeps every value of a list, one of anything else, and an empty list when nothing is ticked", () => {
    expect(formObject(form({ $ACTION_ID_1: "x", features: ["Pool", "ADU"], "liber-person": "seller-1", name: ["A", "B"] }), schema)).toEqual({ features: ["Pool", "ADU"], name: "A" });
    expect(formObject(form({ name: "A" }), schema)).toEqual({ features: [], name: "A" });
  });

  it("sees a list behind whatever a schema wraps around it", () => {
    const homeTypes = choices(["HOME", "CONDO"]);
    const both = form({ homeTypes: ["HOME", "CONDO"], note: ["one", "two"] });
    const wrapped = [z.object({ homeTypes, note: optionalText(9) }), z.object({ homeTypes: homeTypes.optional(), note: z.string() }).refine(() => true),
      z.preprocess((value) => value, z.object({ homeTypes })), z.discriminatedUnion("kind", [z.object({ homeTypes, kind: z.literal("a") }), z.object({ kind: z.literal("b") })])];
    for (const one of wrapped) expect(formObject(both, one)).toEqual({ homeTypes: ["HOME", "CONDO"], note: "one" });
    expect(formObject(form({}), wrapped[0]!)).toEqual({ homeTypes: [] });
  });

  it("puts one message next to every wrong field", () => {
    const refusal = (value: unknown) => { try { parseInput(schema, value); } catch (error) { return error as AppError; } };
    expect(refusal({ features: [], name: " " })).toMatchObject({ code: "INVALID", errors: { name: "Enter a name." }, message: "Enter a name.", status: 400 });
    expect(refusal({ features: [], name: "", price: "0" })).toMatchObject({ errors: { name: "Enter a name.", price: "Enter a price." }, message: "Check the marked fields." });
    expect(refusal({ features: [], name: "taken" })?.errors).toEqual({ name: "Pick another name." });
  });
});

describe("transactions", () => {
  // Prisma reports a collision in raw SQL as P2010 with the database's own code inside.
  const raw = (sqlState: string) => Object.assign(new Error("Raw query failed."), { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: sqlState } } } });

  it("recognises collisions from Prisma's own and from raw queries", () => {
    expect([Object.assign(new Error("x"), { code: "P2034" }), raw("40001"), raw("40P01")].every(isConflict)).toBe(true);
    expect([new Error("x"), raw("23505"), Object.assign(new Error("x"), { code: "P2025" })].some(isConflict)).toBe(false);
  });

  it("runs again after a collision, and gives up after the last attempt", async () => {
    mocks.transaction.mockRejectedValueOnce(raw("40P01")).mockRejectedValueOnce(raw("40001")).mockResolvedValueOnce("done");
    expect(await inTransaction(async () => "done")).toBe("done");
    expect(mocks.transaction).toHaveBeenCalledTimes(3);
    mocks.transaction.mockReset().mockRejectedValue(raw("40001"));
    await expect(inTransaction(async () => "done")).rejects.toMatchObject({ code: "P2010" });
    expect(mocks.transaction).toHaveBeenCalledTimes(4);
  });

  it("does not repeat anything else, and tells unique rules apart", async () => {
    const taken = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["Invite_one_open_per_pair"] } });
    mocks.transaction.mockRejectedValue(taken);
    await expect(inTransaction(async () => null)).rejects.toBe(taken);
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(isUniqueViolation(taken, "Invite_one_open_per_pair")).toBe(true);
    expect(isUniqueViolation(taken, "User_email_key")).toBe(false);
    expect(isUniqueViolation(raw("40001"))).toBe(false);
  });
});

describe("actions", () => {
  const input = z.object({ note: z.string().max(5, "Keep it short.") });
  const run = vi.fn();
  const save = action({ input, limit: { max: 3, name: "save", per: 60 }, name: "note.save", role: "SELLER" }, run);

  it("hands over checked input and the signed-in person, and passes the message on", async () => {
    run.mockResolvedValue({ data: { id: "1" }, message: "Saved" });
    expect(await save(null, form({ note: "hello" }))).toEqual({ data: { id: "1" }, message: "Saved", ok: true });
    expect(run).toHaveBeenCalledWith({ input: { note: "hello" }, user: seller });
    expect(mocks.consume).toHaveBeenCalledWith("save", 3, 60);
  });

  it("refuses before running: signed out, wrong role, over the limit, wrong input", async () => {
    mocks.getSessionUser.mockResolvedValueOnce(null);
    expect(await save(null, form({ note: "a" }))).toMatchObject({ code: "SIGNED_OUT", ok: false });
    mocks.getSessionUser.mockResolvedValueOnce({ id: "b", roles: ["BUYER"] });
    expect(await save(null, form({ note: "a" }))).toMatchObject({ code: "NOT_FOUND", ok: false });
    mocks.consume.mockReturnValueOnce({ allowed: false, retryAfter: 90 });
    expect(await save(null, form({ note: "a" }))).toMatchObject({ code: "RATE_LIMITED", message: expect.stringContaining("2 minutes") });
    expect(await save(null, form({ note: "too long" }))).toMatchObject({ code: "INVALID", errors: { note: "Keep it short." } });
    expect(run).not.toHaveBeenCalled();
  });

  it("does nothing for a page that was made for somebody else", async () => {
    expect(await save(null, form({ "liber-person": "seller-2", note: "a" }))).toMatchObject({ code: "OTHER_PERSON", message: "You're logged in with another account now. Load this page again." });
    expect(run).not.toHaveBeenCalled();
    run.mockResolvedValue(undefined);
    // An empty one comes from a page that does not know it yet.
    for (const mine of ["seller-1", ""]) expect(await save(null, form({ "liber-person": mine, note: "a" }))).toMatchObject({ ok: true });
  });

  it("returns refusals as they are, and hides faults behind one sentence", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    run.mockRejectedValueOnce(conflict("This changed. Reload it."));
    expect(await save(null, form({ note: "a" }))).toMatchObject({ code: "CONFLICT", message: "This changed. Reload it." });
    expect(log).not.toHaveBeenCalled();
    run.mockRejectedValueOnce(new Error("password=hunter2 at buyer@example.test"));
    const failed = await save(null, form({ note: "a" }));
    expect(failed).toMatchObject({ code: "FAILED", ok: false });
    expect(JSON.stringify([failed, log.mock.calls])).not.toMatch(/hunter2|buyer@example/);
    log.mockRestore();
  });

  it("lets redirects through", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/saved;307;" });
    run.mockRejectedValueOnce(redirect);
    await expect(save(null, form({ note: "a" }))).rejects.toBe(redirect);
  });
});

describe("routes", () => {
  const handler = route({ body: z.object({ on: z.boolean() }), name: "POST /api/things/[id]", params: z.object({ id: z.uuid() }), role: "SELLER" },
    async ({ body, params, user }) => ({ body, id: params.id, who: user.id }));
  const id = "0f7bf6be-20e7-4ee5-975e-42733d94ca38";
  const call = (body: unknown = { on: true }, { headers = {}, thing = id }: { headers?: Record<string, string>; thing?: string } = {}) => handler(
    new NextRequest(`https://liber.example/api/things/${thing}`, {
      body: JSON.stringify(body), headers: { "content-type": "application/json", host: "liber.example", origin: "https://liber.example", ...headers }, method: "POST",
    }), { params: Promise.resolve({ id: thing }) });

  it("answers privately with what the handler returns", async () => {
    const response = await call();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ body: { on: true }, id, who: "seller-1" });
  });

  it("gives the same answer to a wrong role and an impossible id", async () => {
    const impossible = await call(undefined, { thing: "../admin" });
    mocks.getSessionUser.mockResolvedValueOnce({ id: "b", roles: ["BUYER"] });
    const wrongRole = await call();
    expect([impossible.status, wrongRole.status]).toEqual([404, 404]);
    expect(await impossible.json()).toEqual(await wrongRole.json());
  });

  it("does nothing for a page that was made for somebody else", async () => {
    const refused = await call(undefined, { headers: { "x-liber-person": "seller-2" } });
    expect([refused.status, await refused.json()]).toEqual([409, { code: "OTHER_PERSON", error: "You're logged in with another account now. Load this page again." }]);
    expect((await call(undefined, { headers: { "x-liber-person": "seller-1" } })).status).toBe(200);
  });

  it("refuses other sites, wrong bodies, and says how long to wait", async () => {
    expect((await call(undefined, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect(await (await call({ on: "yes" })).json()).toMatchObject({ code: "INVALID", errors: { on: expect.any(String) } });
    expect((await call({ on: true, pad: "x".repeat(20_000) })).status).toBe(413);
    const limited = route({ limit: { max: 1, name: "x", per: 60 }, name: "GET /api/x" }, async () => ({ ok: true }));
    mocks.consume.mockReturnValueOnce({ allowed: false, retryAfter: 30 });
    const response = await limited(new NextRequest("https://liber.example/api/x"));
    expect([response.status, response.headers.get("retry-after")]).toEqual([429, "30"]);
  });

  it("answers a link that was opened in a tab of its own with a sentence, and a script with JSON", async () => {
    const paper = route({ name: "GET /api/documents/[id]", params: z.object({ id: z.uuid() }) }, async () => "never");
    const open = (headers: Record<string, string>, thing: string) => paper(new NextRequest(`https://liber.example/api/documents/${thing}`, { headers }), { params: Promise.resolve({ id: thing }) });
    const missing = await open({ "sec-fetch-dest": "document" }, "none");
    expect([missing.status, missing.headers.get("content-type"), missing.headers.get("cache-control"), await missing.text()])
      .toEqual([404, "text/plain; charset=utf-8", "private, no-store", expect.stringMatching(/^[A-Z][^{}]+\.$/)]);
    expect(await (await open({ "sec-fetch-dest": "empty" }, "none")).json()).toMatchObject({ code: "NOT_FOUND" });
    mocks.getSessionUser.mockResolvedValueOnce(null);
    const out = await open({ "sec-fetch-dest": "document" }, id);
    expect([out.status, await out.text()]).toEqual([401, "You're logged out. Log in again."]);
  });

  it("reports a fault without repeating it to the browser", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = route({ name: "GET /api/broken" }, async () => { throw new Error("connection to 10.0.0.1 refused"); });
    const response = await broken(new NextRequest("https://liber.example/api/broken"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("10.0.0.1");
    expect(log).toHaveBeenCalledWith("GET /api/broken failed.", expect.objectContaining({ errorClass: "Error" }));
    log.mockRestore();
  });
});

describe("an outage", () => {
  const away = (kind: string) => Object.assign(new Error("Can't reach database server at db.internal"), { code: "P2010", meta: { driverAdapterError: { cause: { kind } } } });
  const lost = (sqlState: string) => Object.assign(new Error("terminating connection"), { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: sqlState } } } });

  it("is told from a fault", () => {
    const inWords = ["Connection terminated unexpectedly", "timeout exceeded when trying to connect", "Query read timeout"].map((message) => new Error(message));
    for (const error of [away("DatabaseNotReachable"), away("TooManyConnections"), lost("57P01"), lost("08006"), lost("55P03"), lost("57014"), ...["P2024", "P2028"].map((code) => Object.assign(new Error("x"), { code })), ...inWords]) {
      expect(asOutage(error)).toMatchObject({ cause: error, code: "UNAVAILABLE", digest: "LIBER_UNAVAILABLE" });
    }
    for (const error of [away("UniqueConstraintViolation"), lost("23505"), new Error("x"), conflict("Taken."), null]) expect(asOutage(error)).toBe(error);
  });

  it("is said the same way everywhere, and is in the log with its cause", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = await route({ name: "GET /api/x" }, async () => { throw away("DatabaseNotReachable"); })(new NextRequest("https://liber.example/api/x"));
    const refused = await action({ input: z.object({}), name: "x" }, async () => { throw away("ConnectionClosed"); })(null, form({}));
    expect([answer.status, await answer.json()]).toEqual([503, { code: "UNAVAILABLE", error: "LiberDoor can't be reached right now. Try again in a minute." }]);
    expect(refused).toMatchObject({ code: "UNAVAILABLE", message: "LiberDoor can't be reached right now. Try again in a minute.", ok: false });
    expect(log.mock.calls.map(([where]) => where)).toEqual(["GET /api/x could not reach something.", "Action x could not reach something."]);
    log.mockRestore();
  });
});

describe("how long to wait", () => {
  it("rounds up to a time that is long enough", () => {
    expect([0, 1, 59.2, 60, 61, 3_599, 3_600, 7_300].map(waitText))
      .toEqual(["1 second", "1 second", "60 seconds", "1 minute", "2 minutes", "60 minutes", "1 hour", "3 hours"]);
  });
});

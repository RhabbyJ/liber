import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUpload, withKnownType } from "./direct-upload";

type Reply = { body: unknown; status?: number };
type Answer = Reply | "lost";

/** The server's answers in order, and what the browser asked. */
let answers: Answer[];
let asked: { address: string; body: Record<string, unknown> }[];
/** What Storage says to each file that is sent: a status, 0 for a broken connection. */
let stores: { status: number; text?: string }[];
let sent: string[];

class FakeRequest {
  onloadend?: () => void;
  responseText = "";
  status = 0;
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  private address = "";
  abort() { this.status = 0; this.onloadend?.(); }
  open(_method: string, address: string) { this.address = address; }
  send() {
    sent.push(this.address);
    const { status, text = "" } = stores.shift() ?? { status: 200 };
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    this.status = status;
    this.responseText = text;
    queueMicrotask(() => this.onloadend?.());
  }
  setRequestHeader() { /* not looked at */ }
}

const photo = () => new Blob(["12345"], { type: "image/jpeg" });
const open: Reply = { body: { url: "https://storage.test/a" } };
const done: Reply = { body: { photo: { id: "p" } } };
const upload = (more: Partial<Parameters<typeof createUpload>[0]> = {}) => createUpload({ file: photo(), name: "a.jpg", purpose: { homeId: "h", kind: "PHOTO", version: 1 }, ...more });

beforeEach(() => {
  [answers, asked, stores, sent] = [[], [], [], []];
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", async (address: string, { body }: { body: string }) => {
    asked.push({ address, body: JSON.parse(body) as Record<string, unknown> });
    const answer = answers.shift() ?? done;
    if (answer === "lost") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Lets every pause pass at once. */
async function settled<T>(result: Promise<T>) {
  const outcome = result.then((value) => ({ value }), (error: unknown) => ({ error }));
  await vi.runAllTimersAsync();
  return outcome;
}
const ids = () => new Set(asked.map(({ address, body }) => body.id ?? address.split("/")[3]));

describe("sending a file", () => {
  it("opens the upload, sends the file and has it checked, telling how far it is", async () => {
    answers = [open, done];
    const parts: number[] = [];
    expect(await settled(upload({ onProgress: (part) => parts.push(part), order: 4 })())).toEqual({ value: done.body });
    expect(asked.map(({ address }) => address.replace(/[0-9a-f-]{36}/, "<id>"))).toEqual(["/api/uploads", "/api/uploads/<id>/finish"]);
    expect(asked[0]!.body).toMatchObject({ name: "a.jpg", size: 5, type: "image/jpeg" });
    expect(asked[1]!.body).toEqual({ order: 4 });
    expect(parts).toEqual([0.5, 1]);
    expect(sent).toHaveLength(1);
  });

  it("goes on by itself after a lost connection, always as the same upload", async () => {
    answers = ["lost", open, open, "lost", { body: { done: done.body } }];
    stores = [{ status: 0 }, { status: 400, text: '{"statusCode":"409","error":"Duplicate"}' }];
    expect(await settled(upload()())).toEqual({ value: done.body });
    expect(ids().size).toBe(1);
  });

  it("only has it checked when it is there already", async () => {
    answers = [{ body: { url: null } }, done];
    expect(await settled(upload()())).toEqual({ value: done.body });
    expect(sent).toEqual([]);
  });

  it("goes on with an upload that is known, and as a new one when that is closed", async () => {
    answers = [{ body: { code: "UPLOAD_GONE", error: "Over." }, status: 410 }, open, done];
    expect(await settled(upload({ id: "known" })())).toEqual({ value: done.body });
    expect(asked[0]!.body.id).toBe("known");
    expect(ids().size).toBe(2);
  });

  it("begins a new upload when the old one is closed", async () => {
    answers = [{ body: { code: "UPLOAD_GONE", error: "Closed." }, status: 410 }, open, done];
    expect(await settled(upload()())).toEqual({ value: done.body });
    expect(ids().size).toBe(2);
  });

  it("does not ask again when that cannot help, and says why in the server's words", async () => {
    answers = [open, { body: { code: "BAD_FILE", error: "This photo can't be opened." }, status: 422 }];
    expect(await settled(upload()())).toMatchObject({ error: { again: false, message: "This photo can't be opened." } });
    expect(asked).toHaveLength(2);
    answers = [{ body: { code: "RATE_LIMITED", error: "Try again in 4 minutes." }, status: 429 }];
    expect(await settled(upload()())).toMatchObject({ error: { again: true, code: "RATE_LIMITED", message: "Try again in 4 minutes." } });
    expect(asked).toHaveLength(3);
  });

  it("says no to a file that can never work before anything is sent", async () => {
    for (const file of [new Blob([], { type: "image/jpeg" }), new Blob(["x"], { type: "text/plain" })]) {
      expect(await settled(upload({ file })())).toMatchObject({ error: { again: false, code: "BAD_FILE" } });
    }
    expect(asked).toEqual([]);
  });

  it("stops at once when it is cancelled or there is no connection", async () => {
    const stop = new AbortController();
    answers = [open];
    stop.abort();
    expect(await settled(upload({ signal: stop.signal })())).toMatchObject({ error: { code: "CANCELLED" } });
    vi.stubGlobal("navigator", { onLine: false });
    answers = ["lost"];
    asked = [];
    expect(await settled(upload()())).toMatchObject({ error: { again: true, code: "CONNECTION", message: "You're offline. It goes on when you're connected again." } });
    expect(asked).toHaveLength(1);
  });
});

it("knows a file by its ending when the system does not say what it is", () => {
  const type = (name: string, given = "") => withKnownType(new File(["x"], name, { type: given })).type;
  expect([type("IMG 1.JPG"), type("a.b.pdf"), type("x.jpg", "image/jpg"), type("a.heic", "image/heic"), type("notes")]).toEqual(["image/jpeg", "application/pdf", "image/jpeg", "image/heic", ""]);
});

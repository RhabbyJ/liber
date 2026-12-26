import { firstTerms, sameValue, type LoiTerms } from "@liber/validators/src/loi-terms";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "../../lib/action-result";
import { keepDraft } from "./draft-keeper";

const FIRST = firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: null, price: 1_000_000 });
const SOURCE = { base: FIRST, letterId: "letter", role: "SELLER", sequence: 1, terms: FIRST, version: 0 } as const;
type Sent = { sequence: number; terms: LoiTerms; version: number };

/** A server that answers with `answers`, one after the other, and remembers what it was sent. */
function server(...answers: (Error | { body: object; status?: number })[]) {
  const sent: Sent[] = [];
  const request = async (...[, init]: Parameters<typeof fetch>) => {
    sent.push(JSON.parse(String(init!.body)) as Sent);
    const answer = answers[Math.min(sent.length, answers.length) - 1]!;
    if (answer instanceof Error) throw answer;
    return Response.json(answer.body, { status: answer.status ?? 200 });
  };
  return { request, sent };
}

/** A server that takes its time: `reply` answers what was asked last. */
function slowServer() {
  let answer: (response: Response) => void = () => {};
  const sent: Sent[] = [];
  const request = ((...[, init]: Parameters<typeof fetch>) => {
    sent.push(JSON.parse(String(init!.body)) as Sent);
    return new Promise<Response>((resolve) => { answer = resolve; });
  }) as typeof fetch;
  const reply = async (body: object, status = 200) => {
    answer(Response.json(body, { status }));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { reply, request, sent };
}

/** One that keeps what it gets, by the rule of server/loi/draft.ts. The line to it loses what `line` says: a request, an answer, or nothing. */
function realServer(line: ("answer" | "request" | null)[]) {
  let draft: { terms: LoiTerms; version: number } | null = null;
  let saves = 0;
  const request = async (...[, init]: Parameters<typeof fetch>) => {
    const loses = line.shift();
    if (loses === "request") throw new TypeError("offline");
    const { terms, version } = JSON.parse(String(init!.body)) as Sent;
    const isNew = !draft || draft.version === version;
    if (isNew) draft = { terms, version: ++saves };
    if (loses === "answer") throw new TypeError("offline");
    return isNew || sameValue(draft!.terms, terms) ? Response.json({ version: draft!.version }) : Response.json({ code: "DRAFT_CHANGED", draft, error: "Changed elsewhere." }, { status: 409 });
  };
  return { kept: () => draft?.terms.special, request };
}

/** The server has thrown every draft up to this number away. */
const upTo = (gone: number) => async () => ({ data: { gone }, ok: true as const });
const saved = (version: number) => ({ ok: true, version });
const refused = (code: string, message: RegExp | string) => ({ code, message: expect.stringMatching(message), ok: false });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("keeping a draft", () => {
  it("saves after a pause, once for a whole word, and goes on from the saved version", async () => {
    const { request, sent } = server({ body: { version: 1 } }, { body: { version: 2 } });
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "S" });
    draft.change({ ...FIRST, special: "So" });
    // It would leave with the page, so nobody has to be asked.
    expect([draft.view().saving.kind, draft.unsaved()]).toEqual(["saving", false]);
    await vi.advanceTimersByTimeAsync(700);
    expect([sent.length, sent[0]!.terms.special, sent[0]!.version, draft.view().saving.kind, draft.unsaved()]).toEqual([1, "So", 0, "saved", false]);
    draft.change({ ...FIRST, special: "Sold" });
    expect([await draft.save(), sent[1]!.version]).toEqual([saved(2), 1]);
  });

  it("sends what was typed during a request in a second one, never two at a time", async () => {
    const { reply, request, sent } = slowServer();
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "one" });
    const saving = draft.save();
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.unsaved()).toBe(false);
    draft.change({ ...FIRST, special: "two" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect([sent.length, draft.unsaved()]).toEqual([1, true]);
    await reply({ version: 1 });
    await reply({ version: 2 });
    expect([await saving, sent.map(({ terms, version }) => [terms.special, version])]).toEqual([saved(2), [["one", 0], ["two", 1]]]);
  });

  it("keeps trying without a connection and loses nothing", async () => {
    const { request, sent } = server(new TypeError("offline"), new TypeError("offline"), { body: { version: 1 } });
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "Kept" });
    expect([await draft.save(), draft.view().saving.kind, draft.unsaved()]).toEqual([refused("NOT_SAVED", /connection/), "offline", true]);
    await vi.advanceTimersByTimeAsync(3_000 + 10_000);
    expect([sent.length, draft.view().saving.kind, draft.view().terms.special]).toEqual([3, "saved", "Kept"]);
  });

  it("saves every word on a bad line, and never takes its own words for those of another device", async () => {
    const WORDS = ["O", "On", "Onl", "Only"];
    const ways = [null, "answer", "request"] as const;
    // Every way in which the first four requests can go.
    for (let way = 0; way < ways.length ** WORDS.length; way++) {
      const { kept, request } = realServer(WORDS.map((_, at) => ways[Math.floor(way / ways.length ** at) % ways.length]!));
      const draft = keepDraft(SOURCE, () => {}, request);
      const asked = vi.fn();
      draft.subscribe(() => { if (draft.view().elsewhere) asked(); });
      for (const special of WORDS) {
        draft.change({ ...FIRST, special });
        await vi.advanceTimersByTimeAsync(700);
      }
      await vi.advanceTimersByTimeAsync(120_000);
      expect([kept(), draft.view().saving.kind, asked.mock.calls.length], String(way)).toEqual(["Only", "saved", 0]);
    }
  });

  it("does not ask the browser to carry more than it can when the page goes away", async () => {
    const carried: (boolean | undefined)[] = [];
    const request = async (...[, init]: Parameters<typeof fetch>) => { carried.push(init!.keepalive); return Response.json({ version: carried.length }); };
    const draft = keepDraft(SOURCE, () => {}, request);
    for (const special of ["Short", "\u5bb6".repeat(20_000)]) {
      draft.change({ ...FIRST, special });
      await draft.save();
    }
    expect(carried).toEqual([true, false]);
  });

  it("says in words for people that a letter is too long", async () => {
    const draft = keepDraft(SOURCE, () => {}, server({ body: { code: "INVALID", error: "Request body is too large." }, status: 413 }).request);
    draft.change({ ...FIRST, special: "Long" });
    expect(await draft.save()).toEqual(refused("INVALID", /too long to be saved/));
  });

  it("asks which draft counts when another device was faster", async () => {
    const other = { terms: { ...FIRST, special: "From the phone" }, version: 4 };
    const { request, sent } = server({ body: { code: "DRAFT_CHANGED", draft: other, error: "Changed elsewhere." }, status: 409 }, { body: { version: 5 } });
    const draft = keepDraft({ ...SOURCE, version: 2 }, () => {}, request);
    draft.change({ ...FIRST, special: "From here" });
    expect([await draft.save(), draft.view().elsewhere, draft.view().terms.special]).toEqual([refused("DRAFT_CHANGED", "Changed elsewhere."), other, "From here"]);
    draft.settle("here");
    expect([await draft.save(), sent.at(-1)!.terms.special, sent.at(-1)!.version, draft.view().elsewhere]).toEqual([saved(5), "From here", 4, null]);

    const second = keepDraft({ ...SOURCE, version: 2 }, () => {}, server({ body: { code: "DRAFT_CHANGED", draft: other, error: "Changed elsewhere." }, status: 409 }).request);
    second.change({ ...FIRST, special: "From here" });
    await second.save();
    second.settle("there");
    expect([second.view().terms.special, await second.save()]).toEqual(["From the phone", saved(4)]);
  });

  it("asks once, and sends nothing before that is answered", async () => {
    const other = { terms: { ...FIRST, special: "From the phone" }, version: 4 };
    const { reply, request, sent } = slowServer();
    const draft = keepDraft({ ...SOURCE, version: 2 }, () => {}, request);
    draft.change({ ...FIRST, special: "From here" });
    const waiting = [draft.save(), draft.save()];
    await vi.advanceTimersByTimeAsync(0);
    draft.change({ ...FIRST, special: "From here, and more" });
    await reply({ code: "DRAFT_CHANGED", draft: other, error: "Changed elsewhere." }, 409);
    // Whoever looks at the other window and comes back answers with a click, and before that the window gets the focus.
    void draft.flush();
    await vi.advanceTimersByTimeAsync(5_000);
    const no = refused("DRAFT_CHANGED", "Changed elsewhere.");
    expect([await Promise.all(waiting), sent.length, draft.view().elsewhere]).toEqual([[no, no], 1, other]);
    draft.settle("there");
    expect([await draft.save(), sent.length, draft.view()]).toMatchObject([saved(4), 1, { elsewhere: null, terms: other.terms }]);
  });

  it("puts unsaved changes on top of a version that came in between", async () => {
    const { request, sent } = server({ body: { code: "LETTER_CHANGED", error: "The letter changed." }, status: 409 }, { body: { version: 1 } });
    const changed = vi.fn();
    const draft = keepDraft(SOURCE, changed, request);
    draft.change({ ...FIRST, closingDays: 21 });
    expect([await draft.save(), changed.mock.calls.length]).toEqual([refused("LETTER_CHANGED", "The letter changed."), 1]);
    const newer = { ...FIRST, price: 98_000_000 };
    draft.follow({ ...SOURCE, base: newer, sequence: 3, terms: newer });
    expect(draft.view()).toMatchObject({ moved: true, terms: { closingDays: 21, price: 98_000_000 } });
    expect([await draft.save(), sent.at(-1)!.sequence]).toEqual([saved(1), 3]);
  });

  it("loses nothing when a version comes in between while it is saving", async () => {
    const newer = { ...FIRST, price: 98_000_000 };
    const together = { ...newer, closingDays: 21 };
    // The page was read before the server had the words, or just after it.
    for (const had of [false, true]) {
      const { reply, request, sent } = slowServer();
      const draft = keepDraft(SOURCE, () => {}, request);
      draft.change({ ...FIRST, closingDays: 21 });
      const saving = draft.save();
      await vi.advanceTimersByTimeAsync(0);
      draft.follow({ ...SOURCE, base: newer, sequence: 3, terms: had ? together : newer, version: had ? 1 : 0 });
      expect(draft.view()).toMatchObject({ moved: true, terms: together });
      if (had) await reply({ version: 1 });
      else {
        await reply({ code: "LETTER_CHANGED", error: "The letter changed." }, 409);
        await reply({ version: 1 });
      }
      expect([await saving, draft.view().saving.kind, draft.view().terms, sent.map(({ sequence }) => sequence)]).toEqual([saved(1), "saved", together, had ? [1] : [1, 3]]);
    }
  });

  it("follows the server while nothing is being written, and leaves what is being written alone", async () => {
    const { request } = server({ body: { version: 7 } });
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.follow({ ...SOURCE, terms: { ...FIRST, special: "Newer" }, version: 3 });
    expect(draft.view()).toMatchObject({ moved: false, terms: { special: "Newer" } });
    draft.change({ ...FIRST, special: "Mine" });
    draft.follow({ ...SOURCE, terms: { ...FIRST, special: "Newest" }, version: 6 });
    expect(draft.view().terms.special).toBe("Mine");
  });

  it("ignores an old copy of the page", async () => {
    const draft = keepDraft({ ...SOURCE, version: 4 }, () => {}, server({ body: { version: 5 } }).request);
    draft.change({ ...FIRST, special: "Mine" });
    await draft.save();
    // Back shows the page as it was read before.
    draft.follow({ ...SOURCE, version: 4 });
    expect(draft.view().terms.special).toBe("Mine");
  });

  it("starts over after changes were discarded", async () => {
    const { request, sent } = server({ body: { version: 2 } }, { body: { version: 4 } });
    const draft = keepDraft({ ...SOURCE, version: 1 }, () => {}, request);
    draft.change({ ...FIRST, closingDays: 60 });
    await draft.save();
    await draft.discard(upTo(3));
    expect([draft.view().terms, draft.unsaved(), draft.view().saving.kind]).toEqual([FIRST, false, "idle"]);
    // The page behind it was read before that, and may still be shown for a moment.
    draft.follow({ ...SOURCE, terms: { ...FIRST, closingDays: 60 }, version: 2 });
    expect(draft.view().terms).toEqual(FIRST);
    draft.change({ ...FIRST, closingDays: 45 });
    expect([await draft.save(), sent.map(({ version }) => version)]).toEqual([saved(4), [1, 0]]);
  });

  it("writes nothing back once it was discarded, and loses nothing when it could not be", async () => {
    for (const ok of [true, false]) {
      const { reply, request, sent } = slowServer();
      const draft = keepDraft(SOURCE, () => {}, request);
      draft.change({ ...FIRST, special: "one" });
      void draft.save();
      await vi.advanceTimersByTimeAsync(0);
      draft.change({ ...FIRST, special: "two" });
      const onServer = vi.fn(ok ? upTo(2) : async () => ({ code: "UNANSWERED", message: "No answer.", ok: false as const }));
      const discarding = draft.discard(onServer);
      await vi.advanceTimersByTimeAsync(5_000);
      // What is on its way arrives first, or it would come after.
      expect(onServer).not.toHaveBeenCalled();
      await reply({ version: 1 });
      expect(await discarding).toMatchObject({ ok });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([sent.map(({ terms }) => terms.special), draft.view().terms.special]).toEqual(ok ? [["one"], ""] : [["one", "two"], "two"]);
    }
  });

  it("keeps everything when somebody goes on writing while it is being discarded", async () => {
    const { request, sent } = server({ body: { version: 2 } }, { body: { version: 4 } });
    const draft = keepDraft({ ...SOURCE, version: 1 }, () => {}, request);
    draft.change({ ...FIRST, closingDays: 60 });
    await draft.save();
    const discarding = draft.discard(async () => { draft.change({ ...FIRST, closingDays: 60, special: "No, keep it" }); return upTo(3)(); });
    expect(await discarding).toEqual(refused("WENT_ON", /went on/));
    await vi.advanceTimersByTimeAsync(0);
    const all = { closingDays: 60, special: "No, keep it" };
    expect([draft.view(), sent[1]]).toMatchObject([{ saving: { kind: "saved" }, terms: all }, { terms: all, version: 0 }]);
  });

  it("does not save again later what was discarded without a connection for saving", async () => {
    const { request, sent } = server(new TypeError("offline"));
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "Thrown away" });
    await draft.save();
    await draft.discard(upTo(2));
    await vi.advanceTimersByTimeAsync(120_000);
    expect([sent.length, draft.view().saving.kind]).toEqual([1, "idle"]);
    // Its answer got lost, so the server may have had it: a page with that draft is an old one.
    draft.follow({ ...SOURCE, terms: { ...FIRST, special: "Thrown away" }, version: 1 });
    expect(draft.view().terms.special).toBe("");
  });

  it("begins a discarded first letter again with what the next page brings", async () => {
    const { request, sent } = server({ body: { version: 8 } });
    const first = { ...SOURCE, base: null, sequence: 0 };
    const written = { ...FIRST, special: "Thrown away" };
    const draft = keepDraft({ ...first, terms: written, version: 6 }, () => {}, request);
    await draft.discard(upTo(7));
    draft.follow({ ...first, terms: written, version: 5 });
    draft.follow(first);
    expect(draft.view().terms).toEqual(FIRST);
    draft.change({ ...FIRST, special: "New" });
    expect([await draft.save(), sent.at(-1)!.version]).toEqual([saved(8), 0]);
    draft.follow(first);
    expect(draft.view().terms.special).toBe("New");
  });

  it("tries again by itself when the server is busy, and says why it waits", async () => {
    const { request, sent } = server({ body: { code: "UNAVAILABLE", error: "Not now." }, status: 503 }, { body: { version: 1 } });
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "Kept" });
    expect([await draft.save(), draft.view().saving]).toEqual([refused("UNAVAILABLE", "Not now."), { code: "UNAVAILABLE", kind: "refused", words: "Not now." }]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect([sent.length, draft.view().saving.kind]).toEqual([2, "saved"]);
  });

  it("saves a first letter nobody touched, because only a saved one can be sent", async () => {
    const { request, sent } = server({ body: { version: 1 } });
    expect([await keepDraft({ ...SOURCE, base: null, sequence: 0 }, () => {}, request).save(), sent.length]).toEqual([saved(1), 1]);
  });
});

describe("submitting a draft", () => {
  const here = { ...FIRST, special: "From here" };
  const there = { terms: { ...FIRST, special: "From the phone" }, version: 7 };
  const refusal = { code: "DRAFT_GONE", message: "Check the newest changes.", ok: false } as const;
  /** Somebody has written "From here", which is saved as draft 4. `answers`: what the server says to every draft that is submitted. */
  async function review(answers: Record<number, ActionResult>, ...saves: { body: object; status?: number }[]) {
    const { request, sent } = server({ body: { version: 4 } }, ...saves);
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change(here);
    await draft.save();
    const onServer = vi.fn(async (version: number) => answers[version]!);
    return { draft, onServer, result: () => ({ saves: sent.length - 1, submitted: onServer.mock.calls.flat() }) };
  }

  it("takes one request when everything is saved, and says why it was refused", async () => {
    for (const answer of [{ ok: true }, { code: "PRE_APPROVAL_MISSING", message: "Add your pre-approval letter.", ok: false }] as const) {
      const { draft, onServer, result } = await review({ 4: answer });
      expect([await draft.submit(onServer), result()]).toEqual([answer, { saves: 0, submitted: [4] }]);
    }
  });

  it("sends what stands here after it was discarded somewhere else", async () => {
    const { draft, onServer, result } = await review({ 4: refusal, 9: { ok: true } }, { body: { version: 9 } });
    expect([await draft.submit(onServer), result(), draft.view().terms]).toEqual([{ ok: true }, { saves: 1, submitted: [4, 9] }, here]);
  });

  it("sends nothing but asks when another device has saved something else", async () => {
    const { draft, onServer, result } = await review({ 4: refusal }, { body: { code: "DRAFT_CHANGED", draft: there, error: "Changed elsewhere." }, status: 409 });
    expect([await draft.submit(onServer), result(), draft.view().elsewhere, draft.view().terms]).toEqual([refused("DRAFT_CHANGED", "Changed elsewhere."), { saves: 1, submitted: [4] }, there, here]);
  });

  it("sends nothing that was written after the press", async () => {
    const { reply, request } = slowServer();
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change(here);
    const onServer = vi.fn(async () => ({ ok: true }) as const);
    const submitting = draft.submit(onServer);
    await vi.advanceTimersByTimeAsync(0);
    draft.change({ ...here, price: 1_200_000 });
    await reply({ version: 4 });
    await reply({ version: 5 });
    expect([await submitting, onServer.mock.calls.length, draft.view()]).toMatchObject([refused("WENT_ON", /went on/), 0, { saving: { kind: "saved" }, terms: { price: 1_200_000 } }]);
    expect([await draft.submit(onServer), onServer.mock.calls]).toEqual([{ ok: true }, [[5]]]);
  });

  it("sends nothing when somebody takes the draft of the other device while this one waits", async () => {
    const { reply, request, sent } = slowServer();
    const draft = keepDraft(SOURCE, () => {}, request);
    draft.change({ ...FIRST, special: "From" });
    void draft.flush();
    await vi.advanceTimersByTimeAsync(0);
    draft.change(here);
    const onServer = vi.fn(async () => ({ ok: true }) as const);
    const submitting = draft.submit(onServer);
    await reply({ code: "DRAFT_CHANGED", draft: there, error: "Changed elsewhere." }, 409);
    draft.settle("there");
    await vi.advanceTimersByTimeAsync(5_000);
    expect([await submitting, sent.length, onServer.mock.calls.length, draft.view()]).toMatchObject([refused("DRAFT_CHANGED", "Changed elsewhere."), 1, 0, { elsewhere: null, terms: there.terms }]);
  });

  it("sends nothing that the page has only just brought along", async () => {
    const { draft, onServer, result } = await review({ 4: refusal });
    onServer.mockImplementationOnce(async () => { draft.follow({ ...SOURCE, ...there }); return refusal; });
    expect([await draft.submit(onServer), result(), draft.view().terms]).toEqual([refusal, { saves: 0, submitted: [4] }, there.terms]);
  });
});

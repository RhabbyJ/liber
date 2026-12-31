import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "../../lib/action-result";
import { NO_ANSWERS, type BuyerAnswers, type ProfilePart } from "../../lib/buyer-profile";
import { createAutosave, type Change } from "./autosave";

const saved = { message: "Saved", ok: true } as const;
const no = (code: string, message = "No.", offline?: true) => ({ code, message, offline, ok: false }) as const;
const offline = no("UNANSWERED", "You're offline.", true);
const place = (slug: string) => ({ closed: false, context: "", name: slug, slug, within: [] });
const begun: BuyerAnswers = { ...NO_ANSWERS, areas: [place("pasadena")], budgetMax: 800_000, homeTypes: ["HOME"], mustHaves: ["GARAGE"] };

/** An autosave whose requests are answered with `next`, one after the other, and then all with "Saved". */
function start({ typed, wait = 0 }: { typed?: Partial<BuyerAnswers>; wait?: number } = {}) {
  const next: ActionResult[] = [];
  const sent: { before?: Record<string, unknown>; now: Record<string, unknown>; part: ProfilePart }[] = [];
  let open = 0;
  const autosave = createAutosave(begun, async (part, form) => {
    expect(open).toBe(0);
    open += 1;
    const { before, ...now } = Object.fromEntries([...new Set(form.keys())].map((name) => [name, form.getAll(name).length > 1 ? form.getAll(name) : form.get(name)]));
    sent.push({ ...(typeof before === "string" ? { before: JSON.parse(before) as Record<string, unknown> } : {}), now, part });
    await new Promise((done) => setTimeout(done, wait));
    open -= 1;
    return next.shift() ?? saved;
  }, typed);
  /** Changes something and waits until everything is sent. */
  const change = async (what: Change) => { autosave.change(what); await vi.runAllTimersAsync(); };
  const save = async (again?: boolean) => { const answer = autosave.save(again); await vi.runAllTimersAsync(); return answer; };
  const now = () => { const { state, trouble } = autosave.view(); return trouble ? `${state}: ${trouble.message}` : state; };
  return { ...autosave, change, next, now, save, sent, type: autosave.change };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("saving while somebody answers", () => {
  it("waits for a pause, and says that all is saved only when it is", async () => {
    const page = start({ wait: 100 });
    expect(page.now()).toBe("idle");
    page.type({ budgetMax: 850_000 });
    await vi.advanceTimersByTimeAsync(600);
    page.type({ timeline: "ASAP" });
    await vi.advanceTimersByTimeAsync(600);
    expect(page.sent).toEqual([]);
    expect(page.now()).toBe("saving");
    await vi.advanceTimersByTimeAsync(150);
    expect(page.sent).toMatchObject([{ before: { budgetMax: "800000", timeline: "" }, now: { budgetMax: "850000", timeline: "ASAP" }, part: "money" }]);
    // Something typed while a request is on its way goes with the next one.
    page.type({ budgetMax: 900_000 });
    await vi.advanceTimersByTimeAsync(60);
    expect(page.now()).toBe("saving");
    await vi.runAllTimersAsync();
    expect(page.sent.slice(1)).toMatchObject([{ before: { budgetMax: "850000", timeline: "ASAP" }, now: { budgetMax: "900000" }, part: "money" }]);
    expect(page.now()).toBe("saved");
  });

  it("sends only the parts that were changed, the home before the budget and the features", async () => {
    const page = start();
    await page.change({ bio: "Hello.", budgetMax: 900_000, homeTypes: ["LAND"], mustHaves: ["POOL"] });
    expect(page.sent.map(({ part }) => part)).toEqual(["home", "money", "features", "about"]);
    await page.change({ bio: "Hello." });
    expect(page.sent).toHaveLength(4);
  });

  it("holds back what cannot be meant yet, and nothing else", async () => {
    const page = start();
    await page.change({ bio: "Hello.", budgetMax: 850 });
    expect(page.sent.map(({ part }) => part)).toEqual(["about"]);
    expect(page.now()).toBe("waiting");
    expect(page.unsaved()).toEqual({ budgetMax: 850 });
    await page.change({ budgetMax: 850_000 });
    expect(page.sent.at(-1)).toMatchObject({ before: { budgetMax: "800000" }, now: { budgetMax: "850000" } });
    expect(page.now()).toBe("saved");
  });
});

describe("when something goes wrong", () => {
  it("sends a part whole after a lost answer, because the server may have taken it", async () => {
    const page = start();
    page.next.push(no("UNANSWERED", "LiberDoor didn't answer."));
    await page.change({ bio: "Hello.", budgetMax: 1_900_000 });
    expect(page.now()).toBe("failed: LiberDoor didn't answer. Your last answer isn't saved yet.");
    // Nothing else gets through either.
    expect(page.sent).toHaveLength(1);
    // The old price again: for the page nothing is changed, and on the server it may be.
    await page.change({ budgetMax: 800_000 });
    expect(page.sent.slice(1)).toMatchObject([{ now: { budgetMax: "800000" }, part: "money" }, { before: { bio: "" }, now: { bio: "Hello." }, part: "about" }]);
    expect(page.sent[1]).not.toHaveProperty("before");
    expect(page.now()).toBe("saved");
    await page.change({ budgetMax: 850_000 });
    expect(page.sent.at(-1)).toMatchObject({ before: { budgetMax: "800000" } });
  });

  it("keeps everything without a connection and leaves the words to the shell", async () => {
    const page = start();
    page.next.push(offline);
    await page.change({ budgetMax: 850_000 });
    expect(page.now()).toBe("waiting");
    page.next.push(offline);
    expect(await page.save(true)).toEqual(offline);
    expect(await page.save(true)).toBeNull();
    // It was never sent, so nothing about it is unsure.
    expect(page.sent.at(-1)).toMatchObject({ before: { budgetMax: "800000" }, now: { budgetMax: "850000" } });
    expect(page.now()).toBe("saved");
  });

  it("has no trouble left when what could not be saved is taken back", async () => {
    const page = start();
    page.next.push(offline);
    await page.change({ budgetMax: 850_000 });
    await page.change({ budgetMax: 800_000 });
    expect(page.sent).toHaveLength(1);
    expect(page.now()).toBe("idle");
  });

  it("asks again about something refused only when it is something else, or when somebody wants that", async () => {
    const page = start();
    page.next.push(no("CONFLICT", "One of your places was just closed."));
    await page.change({ areas: [place("vernon")], bio: "Hello." });
    expect(page.sent.map(({ part }) => part)).toEqual(["areas", "about"]);
    expect(page.now()).toBe("failed: One of your places was just closed.");
    await page.change({ timeline: "ASAP" });
    expect(page.sent.map(({ part }) => part)).toEqual(["areas", "about", "money"]);
    expect(page.now()).toBe("failed: One of your places was just closed.");
    expect(await page.save()).toMatchObject({ code: "CONFLICT" });
    expect(await page.save(true)).toBeNull();
    expect(page.now()).toBe("saved");
  });

  it("answers with what is wrong now, not with what was wrong on the way", async () => {
    const page = start({ wait: 100 });
    page.next.push(no("INVALID", "This looks like a phone number."));
    page.type({ bio: "Call me." });
    setTimeout(() => page.type({ bio: "Hello." }), 50);
    expect(await page.save()).toBeNull();
    expect(page.sent).toHaveLength(2);
    expect(page.now()).toBe("saved");
  });

  it("never sends again once somebody else is logged in here", async () => {
    const page = start();
    page.next.push(no("OTHER_PERSON", "You're logged in with another account now."));
    await page.change({ budgetMax: 850_000 });
    await page.change({ bio: "Hello." });
    expect(await page.save(true)).toMatchObject({ code: "OTHER_PERSON" });
    expect(await page.saveMissing(["budgetMax"])).toMatchObject({ code: "OTHER_PERSON" });
    expect(page.sent).toHaveLength(1);
    expect(page.now()).toBe("failed: You're logged in with another account now.");
    expect(page.view().answers).toMatchObject({ bio: "Hello.", budgetMax: 850_000 });
  });
});

it("sends once more only what the server lacks", async () => {
  const page = start();
  const done = page.saveMissing(["areas", "budgetMax"]);
  await vi.runAllTimersAsync();
  expect(await done).toBeNull();
  expect(page.sent).toMatchObject([
    { before: { areas: [] }, now: { areas: "pasadena" }, part: "areas" },
    { before: { budgetMax: "", budgetMin: "", timeline: "" }, now: { budgetMax: "800000" }, part: "money" },
  ]);
  expect(page.sent).toHaveLength(2);
  expect(page.now()).toBe("saved");
});

it("goes on with what was typed before and never arrived", async () => {
  const page = start();
  page.next.push(no("UNANSWERED"));
  await page.change({ budgetMax: 850 });
  await page.change({ financing: "CASH", mustHaves: [], timeline: "ASAP" });
  // Nobody knows what became of the features, so they go again as a whole.
  expect(page.unsaved()).toEqual({ budgetMax: 850, financing: "CASH", mustHaves: [], niceToHaves: [], timeline: "ASAP" });
  const back = start({ typed: { ...page.unsaved(), budgetMax: 850_000 } });
  expect(back.view().answers).toMatchObject({ budgetMax: 850_000, financing: "CASH", homeTypes: ["HOME"], mustHaves: [], timeline: "ASAP" });
  expect(await back.save()).toBe(null);
  expect(back.sent.map(({ part }) => part)).toEqual(["money", "features"]);
});

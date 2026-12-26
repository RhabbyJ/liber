import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import type { Tour } from "../../lib/tour-times";
import type { Chat } from "./chat";
import { nextStep, nextSteps, profileHref, readyLines, timesWords, whyClosed } from "./next-step";

const now = new Date("2026-12-24T17:00:00Z");
const la = "America/Los_Angeles";
const chat = (more: Partial<Chat>) => ({ letter: null, person: { code: "", color: 0, name: "Maya R." }, role: "SELLER", state: { kind: "open" }, toured: null, tours: [], wroteAt: null, ...more }) as Chat;
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
const tour = (status: Tour["status"], hours: number | number[], by: Tour["by"] = "them"): Tour => {
  const slots = [hours].flat().map((many) => ({ at: later(many) }));
  return { by, decidedBy: null, id: status, minutes: 60, slots, startsAt: status === "CONFIRMED" ? slots[0]!.at : null, status };
};
const letter = (turn: "them" | "you" | null, label: string) => ({ deadline: null, href: "", id: "", label, price: null, tone: turn === "you" ? "wait" : "info", turn }) as Chat["letter"];
const texts = (more: Partial<Chat>, at = now, zone = la) => nextSteps(chat(more), at, zone).map(({ text }) => plainSpaces(text));

describe("next step", () => {
  it("puts a tour in the next hours before a turn, and a later one after it", () => {
    const mine = letter("you", "Your turn to answer");
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", 5)] })).toEqual(["Tour today 2 PM", "LOI: your turn to answer"]);
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", -0.5)] })).toEqual(["Tour today 8:30 AM", "LOI: your turn to answer"]);
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", 50)] })).toEqual(["LOI: your turn to answer", "Tour Sat 11 AM"]);
    expect(texts({ tours: [tour("CONFIRMED", 50), tour("PROPOSED", 60)] })).toEqual(["Pick a tour time"]);
    expect(texts({ tours: [tour("CONFIRMED", 50), tour("PROPOSED", 60, "me")] })).toEqual(["Tour Sat 11 AM"]);
    expect(texts({ tours: [tour("PROPOSED", 60, "me")] })).toEqual(["Tour suggested"]);
  });

  it("says that a tour of the next hours is to be moved, until it has begun", () => {
    expect(texts({ tours: [tour("CONFIRMED", 5), tour("PROPOSED", 7)] })).toEqual(["Move today's tour?"]);
    expect(texts({ tours: [tour("CONFIRMED", 20), tour("PROPOSED", [30, 31])] })).toEqual(["Move tomorrow's tour?"]);
    expect(texts({ tours: [tour("CONFIRMED", 5), tour("PROPOSED", 7, "me")] })).toEqual(["Tour today 2 PM"]);
    expect(texts({ tours: [tour("CONFIRMED", -0.5), tour("PROPOSED", 7)] })).toEqual(["Tour today 8:30 AM"]);
    expect(nextStep(chat({ tours: [tour("CONFIRMED", 5), tour("PROPOSED", 7)] }), now)).toMatchObject({ kind: "pick", tone: "wait" });
  });

  it("has a place for the tour and for the letter", () => {
    const aligned: Chat["letter"] = { ...letter(null, "Terms aligned")!, tone: "good" };
    expect(texts({ letter: aligned, tours: [tour("CONFIRMED", 50)] })).toEqual(["Tour Sat 11 AM", "LOI: terms aligned"]);
    expect(texts({ letter: letter("you", "Not sent yet"), tours: [tour("PROPOSED", 60)] })).toEqual(["LOI: not sent yet", "Pick a tour time"]);
    expect(texts({ letter: letter("them", "Waiting for an answer"), tours: [tour("PROPOSED", 60, "me")] })).toEqual(["Tour suggested", "LOI: waiting for an answer"]);
    expect(texts({ letter: aligned })).toEqual(["LOI: terms aligned"]);
  });

  it("forgets what is over", () => {
    expect(texts({ tours: [tour("PROPOSED", -1)] })).toEqual([]);
    expect(texts({ letter: letter(null, "Declined") })).toEqual([]);
    expect(nextStep(chat({}), now)).toBeNull();
  });

  it("asks about the tour for three days, when nothing else is waiting", () => {
    const [tuesday, before] = ["2026-12-22T18:00:00.000Z", "2026-12-21T16:00:00.000Z"];
    expect(texts({ toured: tuesday })).toEqual(["How was your tour?"]);
    // The job that closes tours has not run yet.
    expect(texts({ role: "BUYER", tours: [tour("CONFIRMED", -2)] })).toEqual(["How was your tour?"]);
    expect(texts({ toured: before })).toEqual([]);
    // Whoever has written since has said it, but for a buyer the letter is still to come.
    expect(texts({ toured: tuesday, wroteAt: before })).toEqual(["How was your tour?"]);
    expect(texts({ toured: tuesday, wroteAt: later(-1) })).toEqual([]);
    expect(texts({ mayStartLetter: true, role: "BUYER", toured: tuesday, wroteAt: later(-1) })).toEqual(["How was your tour?"]);
    expect(texts({ toured: tuesday, tours: [tour("PROPOSED", 60)] })).toEqual(["Pick a tour time"]);
    expect(texts({ letter: letter("them", "Waiting for an answer"), toured: tuesday })).toEqual(["LOI: waiting for an answer"]);
  });

  it("before a reply names the end, not the time that is left", () => {
    const state = { kind: "waiting", replyBy: "2026-12-26T19:00:00.000Z" } as const;
    expect(nextSteps(chat({ role: "BUYER", state }), now, la)).toMatchObject([{ kind: "reply", tone: "wait" }]);
    expect([texts({ role: "BUYER", state }), texts({ state })]).toEqual([["Reply by Sat 11 AM"], ["Waiting for Maya until Sat 11 AM"]]);
    expect(texts({ role: "BUYER", state }, new Date("2026-12-26T18:00:00Z"), "America/New_York")).toEqual(["Reply by 11 AM PT today"]);
    // The page was open while the time ran out.
    expect(nextStep(chat({ state }), new Date(state.replyBy))).toMatchObject({ kind: "ended", text: "Expired" });
  });

  it("names the way to the times by what there is already", () => {
    const words = (more: Partial<Chat>) => timesWords(chat(more), now);
    expect([words({ role: "BUYER" }), words({})]).toEqual(["Request a tour", "Suggest tour times"]);
    expect(words({ tours: [tour("PROPOSED", 60)] })).toBe("Suggest other times");
    expect(words({ tours: [tour("CONFIRMED", 50), tour("PROPOSED", 60)] })).toBe("Change the tour");
    // What is over leaves room for a new one.
    expect([words({ role: "BUYER", tours: [tour("CONFIRMED", -2)] }), words({ tours: [tour("PROPOSED", -1)] })]).toEqual(["Request a tour", "Suggest tour times"]);
  });

  it("has lines for the way to a tour, and does not ask to see a home that is seen", () => {
    const lines = (more: Partial<Chat>) => { const { above, menu } = readyLines(chat(more), now); return [above.length, menu.some(({ value }) => value === "SEE_IT")]; };
    for (const role of ["BUYER", "SELLER"] as const) {
      expect([24, 2.5, -0.5, -2].map((hours) => lines({ role, tours: [tour("CONFIRMED", hours)] })[0])).toEqual([0, 3, 3, 0]);
      expect(lines({ role, tours: [tour("PROPOSED", 2)] })).toEqual([0, role === "BUYER"]);
    }
    expect([24, -0.5, -2].map((hours) => lines({ role: "BUYER", tours: [tour("CONFIRMED", hours)] })[1])).toEqual([false, false, false]);
    expect(lines({ role: "BUYER", toured: later(-30) })).toEqual([0, false]);
  });

  it("nothing is due on hold or after the end", () => {
    const tours = [tour("CONFIRMED", 5)];
    expect(texts({ state: { kind: "hold" }, tours })).toEqual(["On hold"]);
    expect(texts({ state: { at: "", kind: "ended", reason: "WITHDRAWN_BY_YOU" }, tours })).toEqual(["Withdrawn"]);
  });
});

describe("a chat in which nobody can write", () => {
  it("says why, and before the first reply how long the time stands still", () => {
    const why = (more: Partial<Chat>) => whyClosed(chat({ answered: true, ...more }), now);
    expect(why({})).toBeUndefined();
    expect(why({ state: { kind: "waiting", replyBy: later(5) } })).toBeUndefined();
    expect(why({ answered: false, state: { kind: "waiting", replyBy: later(-1) } })).toBe("This invite expired without a reply.");
    expect(why({ state: { kind: "hold" } })).toBe("This chat is on hold. You can write again when the hold is lifted.");
    expect(why({ answered: false, state: { kind: "hold" } })).toBe("Maya will have at least a day to reply once the hold is lifted.");
    expect(why({ state: { at: later(-1), kind: "ended", reason: "ENDED_BY_OTHER" } })).toBe("Maya ended this chat.");
    const back = { answered: false, state: { at: later(-1), interestedAt: later(0), kind: "ended" } } as const;
    expect(why({ ...back, state: { ...back.state, reason: "DECLINED" } })).toBe("Maya declined this invite. Maya is still interested.");
    expect(why({ ...back, state: { ...back.state, reason: "EXPIRED" } })).toBe("This invite expired without a reply. Maya is still interested.");
    expect(why({ ...back, role: "BUYER", state: { ...back.state, reason: "EXPIRED" } })).toBe("This invite expired without a reply. You told Maya that you're still interested.");
  });

  it("leads to the buyer's page beside the home the chat is about, and only while it is open for the seller", () => {
    const shown = { blocked: false, home: { id: "oak" }, profileId: "p", state: { kind: "open" } } as const;
    expect(profileHref(shown)).toBe("/buyers/p?home=oak");
    expect(profileHref({ ...shown, state: { at: "", kind: "ended", reason: "EXPIRED" } })).toBe("/buyers/p?home=oak");
    for (const more of [{ blocked: true }, { profileId: null }, { state: { kind: "hold" } as const }]) expect(profileHref({ ...shown, ...more })).toBeNull();
  });
});

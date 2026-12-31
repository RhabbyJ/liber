import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import type { Tour } from "../../lib/tour-times";
import type { Chat } from "./chat";
import { heldWords, nextStep, nextSteps, profileHref, readyLines, timesWords, whyClosed } from "./next-step";

const now = new Date("2026-12-24T17:00:00Z");
const la = "America/Los_Angeles";
const chat = (more: Partial<Chat>) => ({ last: { at: "2026-12-24T16:00:00.000Z", text: "", you: true }, letter: null, person: { code: "", color: 0, name: "Maya R." }, role: "SELLER", state: { kind: "open" }, toured: null, tours: [], wroteAt: null, ...more }) as Chat;
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
const tour = (status: Tour["status"], hours: number | number[], by: Tour["by"] = "them"): Tour => {
  const slots = [hours].flat().map((many) => ({ at: later(many) }));
  return { by, decidedBy: null, id: status, minutes: 60, slots, startsAt: status === "CONFIRMED" ? slots[0]!.at : null, status };
};
const letter = (turn: "them" | "you" | null, label: string) => ({ deadline: null, facts: [], held: null, href: "", id: "", label, over: null, price: null, state: "declined", tone: turn === "you" ? "wait" : "info", turn }) as Chat["letter"];
const texts = (more: Partial<Chat>, at = now, zone = la) => nextSteps(chat(more), at, zone).map(({ text }) => plainSpaces(text));

describe("next step", () => {
  it("puts a tour in the next hours before a turn, and a later one after it", () => {
    const mine = letter("you", "Your turn to answer");
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", 5)] })).toEqual(["Tour today 2 PM", "LOI: your turn to answer"]);
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", -0.5)] })).toEqual(["Tour today 8:30 AM", "LOI: your turn to answer"]);
    expect(texts({ letter: mine, tours: [tour("CONFIRMED", 50)] })).toEqual(["LOI: your turn to answer", "Tour Sat 11 AM"]);
    expect(texts({ tours: [tour("CONFIRMED", 50), tour("PROPOSED", 60)] })).toEqual(["Pick a tour time"]);
    expect(texts({ tours: [tour("CONFIRMED", 50), tour("PROPOSED", 60, "me")] })).toEqual(["Tour Sat 11 AM"]);
    expect(texts({ tours: [tour("PROPOSED", [60, 61], "me")] })).toEqual(["Tour suggested, until Sat 10 PM"]);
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
    expect(texts({ letter: letter("them", "Waiting for an answer"), tours: [tour("PROPOSED", 60, "me")] })).toEqual(["Tour suggested, until Sat 9 PM", "LOI: waiting for Maya"]);
    expect(texts({ letter: aligned })).toEqual(["LOI: terms aligned"]);
  });

  it("forgets what is over", () => {
    expect(texts({ tours: [tour("PROPOSED", -1)] })).toEqual([]);
    expect(texts({ letter: letter(null, "Declined") })).toEqual([]);
    expect(nextStep(chat({}), now)).toBeNull();
  });

  it("stays with a letter that has come to nothing for a week, but a tour comes first", () => {
    const declined = (hours: number): Chat["letter"] => ({ ...letter(null, "Declined")!, over: later(-hours) });
    expect(texts({ letter: declined(20) })).toEqual(["LOI: declined"]);
    expect(texts({ letter: declined(20), tours: [tour("CONFIRMED", 50)] })).toEqual(["Tour Sat 11 AM", "LOI: declined"]);
    expect(texts({ letter: declined(20), toured: "2026-12-22T18:00:00.000Z" })).toEqual(["How was your tour?"]);
    expect(texts({ letter: declined(7 * 24 + 1) })).toEqual([]);
  });

  it("says quietly after three days that somebody waits for an answer, unless something else goes on", () => {
    const last = (days: number, they = true) => ({ at: later(-24 * days), text: "Is it still available?", they, you: !they });
    expect(nextSteps(chat({ last: last(3) }), now, la)).toEqual([{ kind: "answer", text: "Waiting for your answer", tone: "info" }]);
    expect([texts({ last: last(2.9) }), texts({ last: last(9, false) })]).toEqual([[], []]);
    expect(texts({ last: last(5), tours: [tour("CONFIRMED", 50)] })).toEqual(["Tour Sat 11 AM"]);
    expect(texts({ last: last(5), letter: { ...letter(null, "Declined")!, over: later(-20) } })).toEqual(["Waiting for your answer", "LOI: declined"]);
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
    expect(texts({ letter: letter("them", "Waiting for an answer"), toured: tuesday })).toEqual(["LOI: waiting for Maya"]);
  });

  it("before a reply names the end, not the time that is left", () => {
    const state = { kind: "waiting", replyBy: "2026-12-26T19:00:00.000Z" } as const;
    expect(nextSteps(chat({ role: "BUYER", state }), now, la)).toMatchObject([{ kind: "reply", tone: "wait" }]);
    expect([texts({ role: "BUYER", state }), texts({ state })]).toEqual([["Reply by Sat 11 AM"], ["No reply yet, until Sat 11 AM"]]);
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
      const agreed = (hours: number) => ({ ...tour("CONFIRMED", hours), wayIn: "The gate is open." });
      expect([24, 2.5, -0.5, -2].map((hours) => lines({ role, tours: [agreed(hours)] })[0])).toEqual([0, 3, 3, 0]);
      expect(lines({ role, tours: [tour("PROPOSED", 2)] })).toEqual([0, role === "BUYER"]);
    }
    expect([24, -0.5, -2].map((hours) => lines({ role: "BUYER", tours: [tour("CONFIRMED", hours)] })[1])).toEqual([false, false, false]);
    expect(lines({ role: "BUYER", toured: later(-30) })).toEqual([0, false]);
  });

  it("reminds the seller to say how to get in, until they have", () => {
    const first = (more: Partial<Chat>) => readyLines(chat(more), now).above[0]?.label;
    const agreed = tour("CONFIRMED", 24);
    expect([first({ tours: [agreed] }), first({ role: "BUYER", tours: [agreed] }), first({ tours: [{ ...agreed, wayIn: "Ring twice." }] }), first({ tours: [tour("PROPOSED", 24)] })])
      .toEqual(["Say how to get in", undefined, undefined, undefined]);
  });

  it("on hold says until when a letter could be answered, and what can be done after that", () => {
    const held = (by: "them" | "you", hours: number): Partial<Chat> => ({ letter: { ...letter(null, "On hold")!, held: { by, until: later(hours) }, state: by === "you" ? "mine" : "theirs" }, state: { kind: "hold" } });
    const [mine, theirs, over] = [held("you", 50), held("them", 5), held("them", -1)];
    expect([texts(mine), texts(theirs)]).toEqual([["On hold", "LOI runs out Sat 11 AM"], ["On hold", "LOI runs out 2 PM today"]]);
    const words = (more: Partial<Chat>) => plainSpaces(heldWords(chat(more), now)!);
    expect(words(mine)).toBe("Once the hold is lifted, you can answer the LOI until Sat, Dec 26, 11:00 AM PT. After that the same terms can be submitted again.");
    expect(words(theirs)).toMatch(/^Once the hold is lifted, Maya can answer the LOI until /);
    // Its time was over before the page was read again, and after that.
    const again = "The LOI has expired. Once the hold is lifted, the same terms can be submitted again.";
    expect([words(over), words({ letter: { ...letter(null, "Expired")!, over: later(-20), state: "expired" } })]).toEqual([again, again]);
  });

  it("nothing is due on hold or after the end", () => {
    const tours = [tour("CONFIRMED", 5)];
    expect(texts({ state: { kind: "hold" }, tours })).toEqual(["On hold"]);
    expect(heldWords(chat({ letter: letter(null, "Terms aligned") }), now)).toBeNull();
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

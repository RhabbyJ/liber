import { describe, expect, it } from "vitest";
import { arrange, mergeLines, type Item, type Outgoing } from "./arrange";
import type { Line } from "./chat";

const zone = "America/Los_Angeles";
let seq = 0;
const line = (at: string, by: "me" | "them", more: Partial<Line> = {}): Line => ({ at: `2026-12-24T${at}Z`, by, id: `id-${(seq += 1)}`, seq, text: "Hello", ...more });
const outgoing = (clientId: string, at: string): Outgoing => ({ at: `2026-12-24T${at}Z`, clientId, text: "On its way" });
/** "[them]" stands alone, "[them" and "them]" begin and end a minute, "+" follows an earlier minute of the same person. */
const shape = (items: Item[]) => items.map((item) => (item.kind === "bubble" ? `${item.follows ? "+" : ""}${item.begins ? "[" : ""}${item.by}${item.ends ? "]" : ""}` : item.kind)).join(" ");

describe("arrange", () => {
  it("puts what one person writes within a minute together, and starts every day with its name", () => {
    const lines = [line("07:58:10", "them"), line("08:01:00", "them"), line("08:01:20", "them"), line("08:01:59", "them"), line("08:02:00", "them"), line("08:02:01", "me")];
    expect(shape(arrange(lines, [], { zone }))).toBe("day [them] day [them them them] +[them] [me]");
  });

  it("never goes back to a day that is over", () => {
    expect(shape(arrange([line("08:00:00", "them"), line("07:59:59", "me"), line("08:00:01", "them")], [], { zone }))).toBe("day [them] [me] [them]");
  });

  it("starts anew after an event, and proposed times stand where a card belongs", () => {
    const lines = [
      line("20:00:00", "them", { invite: true }), line("20:00:00", "me"), line("20:00:01", "me", { event: "TOUR_PROPOSED", ref: "tour" }), line("20:00:02", "me"),
      line("20:00:03", "them", { event: "TOUR_CONFIRMED" }),
    ];
    expect(shape(arrange(lines, [], { zone }))).toBe("day invite [me] tour [me] event");
  });

  it("marks where the new lines begin", () => {
    const lines = [line("20:00:00", "them"), line("20:00:10", "them"), line("20:00:20", "them")];
    expect(shape(arrange(lines, [], { newFrom: lines[1]!.seq, zone }))).toBe("day [them] new [them them]");
  });

  it("shows a message on its way last, once, and under the key it keeps", () => {
    const lines = [line("20:00:00", "them")];
    // The clock of this computer is an hour behind.
    const waiting = arrange(lines, [outgoing("a", "19:00:00")], { zone });
    expect(shape(waiting)).toBe("day [them] [me]");
    const there = arrange([...lines, line("20:00:05", "me", { clientId: "a" })], [outgoing("a", "19:00:00")], { zone });
    expect(shape(there)).toBe("day [them] [me]");
    expect(there.at(-1)!.key).toBe(waiting.at(-1)!.key);
  });
});

describe("mergeLines", () => {
  it("keeps every line once, in order, and the later copy of it", () => {
    const [one, two, three] = [line("20:00:00", "me"), line("20:01:00", "them"), line("20:02:00", "them")];
    const removed = { ...two!, removed: true as const, text: "Removed" };
    expect(mergeLines([two!, three!], [one!, removed])).toEqual([one, removed, three]);
  });
});

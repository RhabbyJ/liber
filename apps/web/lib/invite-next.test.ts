import { describe, expect, it } from "vitest";
import type { DealEnd, DealState } from "./deal-text";
import { nextStepLink, saidNo, turnedDown } from "./invite-next";

const ended = (reason: DealEnd, interestedAt?: string): DealState => ({ at: "2026-12-12T20:00:00Z", interestedAt, kind: "ended", reason });
const takenBack = "2026-12-25T19:00:00Z";

describe("after an invite", () => {
  it("knows who said no", () => {
    expect((["DECLINED", "ENDED_BY_OTHER", "ENDED_BY_YOU", "BLOCKED_BY_YOU", "EXPIRED", "WITHDRAWN_BY_YOU"] as const).map((reason) => [saidNo(ended(reason)), turnedDown(ended(reason))]))
      .toEqual([[true, true], [true, true], [true, false], [true, false], [false, false], [false, false]]);
    expect([saidNo(ended("DECLINED", takenBack)), turnedDown(ended("DECLINED", takenBack))]).toEqual([false, false]);
    for (const state of [{ kind: "open" }, { kind: "hold" }, { kind: "waiting", replyBy: "2026-12-26T19:00:00Z" }] as const) expect([saidNo(state), turnedDown(state)]).toEqual([false, false]);
  });

  it("offers the same home with that home, and another one without", () => {
    expect(nextStepLink("AGAIN", { buyerProfileId: "b1", homeId: "h1" })).toEqual({ href: "/seller/invite/b1?home=h1", label: "Invite again" });
    expect(nextStepLink("OTHER_HOME", { buyerProfileId: "b1", homeId: "h1" })).toEqual({ href: "/seller/invite/b1", label: "Invite to another home" });
  });
});

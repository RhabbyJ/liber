import { describe, expect, it } from "vitest";
import { dealWords, systemLine, type DealState, type SystemEvent } from "./deal-text";

describe("how a deal stands, in words", () => {
  const label = (state: DealState, role: "BUYER" | "SELLER" = "BUYER") => dealWords(state, role).label;

  it("has one word for each state, the same on both sides", () => {
    const replyBy = "2026-12-26T19:00:00Z";
    expect([label({ kind: "waiting", replyBy }), label({ kind: "waiting", replyBy }, "SELLER")]).toEqual(["Waiting for your reply", "Waiting for a reply"]);
    for (const role of ["BUYER", "SELLER"] as const) {
      expect([label({ kind: "open" }, role), label({ kind: "hold" }, role)]).toEqual(["In contact", "On hold"]);
      expect((["DECLINED", "EXPIRED", "WITHDRAWN", "ENDED", "HOME_GONE"] as const).map((reason) => label({ at: replyBy, kind: "ended", reason }, role)))
        .toEqual(["Declined", "Expired", "Withdrawn", "Ended", "Ended"]);
    }
  });

  it("tells the seller, and nobody else, that a buyer took their no back", () => {
    const state: DealState = { at: "2026-12-20T19:00:00Z", interestedAt: "2026-12-22T19:00:00Z", kind: "ended", reason: "DECLINED" };
    expect(dealWords(state, "SELLER")).toMatchObject({ label: "Still interested", tone: "good" });
    expect(label(state, "BUYER")).toBe("Declined");
  });

  it("tells only the person whom a pause is about what they can do, and where", () => {
    expect(dealWords({ kind: "hold" }, "SELLER")).toEqual({ label: "On hold", sentence: "This chat is on hold. You can write again when the hold is lifted.", tone: "wait" });
    expect(dealWords({ cause: "profile", kind: "hold" }, "BUYER")).toMatchObject({ link: { href: "/buyer/profile" }, sentence: "Your profile is hidden. You can write again once you've changed it and we've looked at it." });
    expect(dealWords({ cause: "account", kind: "hold" }, "SELLER")).toMatchObject({ link: { href: "/account" }, sentence: "Your seller account is on hold. Your account page says why." });
  });
});

describe("what happened, in one line of the chat", () => {
  it("reads like a sentence for whoever did it", () => {
    const lines = (["TOUR_PROPOSED", "TOUR_DECLINED", "LOI_SUBMITTED", "LOI_CORRECTED", "DEAL_ENDED"] as const).map((event) => [systemLine(event, "you"), systemLine(event, "Hope")]);
    expect(lines).toEqual([
      ["You suggested a tour.", "Hope suggested a tour."],
      ["You can't make it then.", "Hope can't make it then."],
      ["You submitted a letter of intent.", "Hope submitted a letter of intent."],
      ["You corrected your letter of intent.", "Hope corrected their letter of intent."],
      ["You ended this chat.", "Hope ended this chat."],
    ]);
  });

  it("says more where it is known", () => {
    expect(systemLine("PRICE_CHANGED", null, "795000")).toBe("The price is now $795,000.");
    expect([systemLine("LOI_SUBMITTED", "you", "again"), systemLine("LOI_COUNTERED", "Hope", "again")]).toEqual(["You propose the same terms again.", "Hope proposes the same terms again."]);
    expect(systemLine("LOI_CORRECTED", "Hope", "counter")).toBe("Hope corrected their counter.");
    expect(systemLine("LOI_EXPIRED", null, "counter")).toBe("The counter expired without a reply.");
    expect(systemLine("TOUR_PROPOSED", "Hope", "again")).toBe("Hope suggested a tour.");
  });

  it("names nobody when it happened by itself", () => {
    expect([systemLine("DEAL_ENDED", null), systemLine("LOI_EXPIRED", null)]).toEqual(["This chat has ended.", "The letter of intent expired without a reply."]);
    for (const event of ["LOI_AGREED", "TOUR_CANCELLED", "INVITE_ACCEPTED"] satisfies SystemEvent[]) expect(systemLine(event, null)).toMatch(/^Somebody [a-z ]+\.$/);
  });
});

import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import type { MatchLine } from "../../lib/match";
import type { BuyerPage, PageDeal, PageHome } from "../../server/buyers/buyer-page";
import { beforeText, inviteOffer, makeReady, notReadyText, notStated, openDeals, otherDeals, otherHome } from "./invite-offer";

const home = { facts: { id: "oak" }, ready: true, status: null } as unknown as PageHome;
const draft = { ...home, ready: false, status: { kind: "NEEDS_PROOF" } } as PageHome;
const deal = (state: PageDeal["state"], homeId = "oak"): PageDeal => ({ conversationId: "c", homeId, homeName: homeId, state });
const waiting = deal({ kind: "waiting", replyBy: "2026-12-26T18:00:00Z" });
const declined = deal({ at: "2026-12-12T20:00:00Z", kind: "ended", reason: "DECLINED" });
const page = (facts: Partial<BuyerPage> = {}) => ({ deals: [], invitesFrom: null, listed: true, ...facts });
const kindOf = (facts: Partial<BuyerPage>, chosen: PageHome | null = home) => inviteOffer(page(facts), chosen).kind;

describe("inviteOffer", () => {
  it("offers one thing: what is open comes first, then what stands in the way, then the invite", () => {
    const later = "2026-12-25T18:00:00Z";
    expect(kindOf({}, null)).toBe("add-home");
    expect(kindOf({ deals: [waiting], invitesFrom: later, listed: false }, draft)).toBe("open");
    expect(kindOf({ invitesFrom: later, listed: false }, draft)).toBe("away");
    expect(kindOf({ invitesFrom: later }, draft)).toBe("not-ready");
    expect(kindOf({ invitesFrom: later })).toBe("none-left");
    expect(kindOf({})).toBe("invite");
  });

  it("only looks at the chosen home, and remembers how the last invite for it ended", () => {
    const elsewhere = deal(waiting.state, "elm");
    expect(inviteOffer(page({ deals: [elsewhere, declined] }), home)).toEqual({ before: declined.state, kind: "invite" });
  });

  it("names the other homes something is open for, and those the buyer turned down", () => {
    const expired = deal({ at: "2026-12-12T20:00:00Z", kind: "ended", reason: "EXPIRED" }, "fir");
    const [open, no] = [deal({ kind: "open" }, "elm"), deal(declined.state, "ash")];
    const back = deal({ ...expired.state, interestedAt: "2026-12-14T20:00:00Z" } as PageDeal["state"], "yew");
    expect(otherDeals([no, expired, back, open, waiting], "oak")).toEqual([open, back, no]);
    expect(openDeals([no, expired, open, waiting])).toEqual([open, waiting]);
  });
});

describe("otherHome", () => {
  const KEYS = ["budget", "area", "type", "beds", "baths"] as const;
  const RESULT = { f: "fits", m: "misses", u: "unknown" } as const;
  /** "ffm": it fits two wishes and misses one. */
  const homeWith = (id: string, results: string, more: Partial<PageHome> = {}) => ({
    ...home, facts: { id }, lines: [...results].map((one, at) => ({ home: "", key: KEYS[at], label: "", result: RESULT[one as "f"], wish: "" })), ...more,
  }) as unknown as PageHome;
  const [house, condo] = [homeWith("house", "mfff"), homeWith("condo", "ffff")];
  const other = (homes: PageHome[], chosen: PageHome | null = house, deals: PageDeal[] = []) => otherHome({ deals, homes }, chosen)?.facts.id;

  it("names a home that suits the buyer better", () => {
    expect(other([condo, house])).toBe("condo");
    expect(other([homeWith("near", "mfff"), homeWith("nearer", "fffm"), homeWith("off", "mmff")], homeWith("far", "mmmf"))).toBe("near");
  });

  it("names none that is chosen already, was offered, cannot be offered yet or says too little", () => {
    expect([other([condo, house], condo), other([condo, house], null), other([house])]).toEqual([undefined, undefined, undefined]);
    expect(other([condo, house], house, [deal(declined.state, "condo")])).toBeUndefined();
    expect(other([homeWith("condo", "ffff", { ready: false }), house])).toBeUndefined();
    expect(other([homeWith("condo", "fuuu"), house])).toBeUndefined();
    expect(other([homeWith("condo", "mmff"), homeWith("house", "mmmf")], homeWith("house", "mmmf"))).toBeUndefined();
  });
});

describe("the words about it", () => {
  it("say how the last invite ended", () => {
    const at = "2026-12-12T20:00:00Z";
    const before = (state: Parameters<typeof beforeText>[0]) => plainSpaces(beforeText(state, "Maya"));
    expect(before({ at, kind: "ended", reason: "DECLINED" })).toBe("Maya declined this home on Dec 12, 2026.");
    expect(before({ at, kind: "ended", reason: "EXPIRED" })).toBe("Your last invite for this home expired on Dec 12, 2026 without a reply.");
    expect(before({ at, interestedAt: "2026-12-14T20:00:00Z", kind: "ended", reason: "DECLINED" })).toBe("Maya is still interested in this home.");
    // The other person ended it: said without pointing at anybody.
    expect(before({ at, kind: "ended", reason: "ENDED_BY_OTHER" })).toBe("Your last chat about this home ended on Dec 12, 2026.");
  });

  it("say what a home still needs, with nothing to press while there is only waiting", () => {
    expect(notReadyText({ kind: "NEEDS_DETAILS" }, "Maya")).toEqual({ action: "Add the address", text: "Add the address first. Once we've checked that this home is yours to sell, you can invite Maya." });
    expect(notReadyText({ kind: "NEEDS_PROOF" }, "Maya").text).toBe("Confirm that you own this home. Once we've checked your papers, you can invite Maya.");
    expect(notReadyText({ kind: "IN_REVIEW", since: "2026-12-12T20:00:00Z" }, "them")).toEqual({ action: null, text: "We're checking the papers for this home. You can invite them as soon as that is done." });
    expect(notReadyText(null, "Maya").action).toBeNull();
  });

  it("lead to where that is done, and back from there", () => {
    expect(makeReady("oak", { kind: "NEEDS_PROOF" }, "/buyers/maya?home=oak")).toEqual({ href: "/seller/properties/oak/edit?next=%2Fbuyers%2Fmaya%3Fhome%3Doak#ownership", label: "Confirm you own it" });
    expect([makeReady("oak", { kind: "IN_REVIEW", since: "2026-12-12T20:00:00Z" }, "/saved"), makeReady("oak", null, "/saved")]).toEqual([null, null]);
  });

  it("name what the seller has not said about the home", () => {
    const line = (key: MatchLine["key"], result: MatchLine["result"]) => ({ home: "", key, label: "", result, wish: "" });
    expect(notStated([line("beds", "fits"), line("size", "unknown"), line("year", "unknown"), line("nice", "unknown"), line("area", "misses")])).toBe("size and year built");
    expect(notStated([line("beds", "fits")])).toBe("");
  });
});

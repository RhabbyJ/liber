import { describe, expect, it } from "vitest";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { plainSpaces } from "../../lib/format";
import { activeText, badgeName, checksOf, downPaymentText, newsText, visitWord } from "./words";

const buyer = (facts: Partial<BuyerFacts>) => ({ badges: [], downPayment: null, financing: null, person: { code: "A1", color: 1, name: "Maya R." }, wishes: { budgetMax: null }, ...facts }) as unknown as BuyerFacts;
const badge = (type: string, isTest = false) => ({ expiresAt: "2027-02-22T20:00:00Z", isTest, type }) as BuyerFacts["badges"][number];

describe("activeText", () => {
  it("counts days as they are in Los Angeles", () => {
    const now = new Date("2026-12-24T08:30:00Z"); // half past midnight there
    expect(activeText("2026-12-24T08:01:00Z", now)).toBe("Active today");
    expect(activeText("2026-12-24T07:59:00Z", now)).toBe("Active yesterday");
    expect(activeText("2026-12-20T20:00:00Z", now)).toBe("Active 4 days ago");
    expect(plainSpaces(activeText("2026-12-03T20:00:00Z", now))).toBe("Active Dec 3");
    // A clock that is a little behind.
    expect(activeText("2026-12-24T08:31:00Z", now)).toBe("Active today");
  });
});

describe("badgeName", () => {
  it("says who pays everything in cash and has shown it, and nothing of the kind otherwise", () => {
    const [funds, loan] = [badge("VERIFIED_FUNDS"), badge("PRE_APPROVED")];
    expect([badgeName(funds, "CASH"), badgeName(funds, "CONVENTIONAL"), badgeName(funds)]).toEqual(["Cash buyer, verified funds", "Verified funds", "Verified funds"]);
    expect([badgeName(badge("VERIFIED_FUNDS", true), "CASH"), badgeName(loan, "CASH")]).toEqual(["Verified funds (test)", "Pre-approved"]);
  });
});

describe("what a seller reads about their own visits", () => {
  const [before, after] = ["2026-12-20T18:00:00.000Z", "2026-12-20T18:00:00.001Z"];
  const word = (visits: Partial<Parameters<typeof visitWord>[0]>) => visitWord({ isNew: false, viewedAt: null, wishes: { budgetMax: 900_000 }, ...visits });

  it("is new until they open somebody, then viewed, and updated from the next change to the next visit", () => {
    expect(word({})).toBeNull();
    expect(word({ isNew: true })).toEqual({ news: true, text: "New" });
    expect(word({ viewedAt: before })).toEqual({ news: false, text: "Viewed" });
    expect(word({ updatedAt: after, viewedAt: before })).toEqual({ news: true, text: "Updated" });
    // The card still has what the server said, and the visit since then is known in the browser only.
    expect(word({ isNew: true, updatedAt: before, viewedAt: after })).toEqual({ news: false, text: "Viewed" });
    expect(word({ isNew: true, updatedAt: null, viewedAt: after })).toEqual({ news: false, text: "Viewed" });
  });

  it("says when something changed, and what they saw before where that is known", () => {
    const now = new Date("2026-12-24T20:00:00Z");
    const text = (updatedAt: string, was: { areas: string[]; budgetMax: number | null } | null = null) => plainSpaces(newsText({ updatedAt, was, wishes: { budgetMax: 900_000 } }, now).join(" "));
    expect(text("2026-12-24T09:00:00Z")).toBe("Updated today, after you last looked");
    expect(text("2026-12-20T18:00:00Z")).toBe("Updated 4 days ago, after you last looked");
    expect(text("2026-12-03T18:00:00Z")).toBe("Updated Dec 3, after you last looked");
    expect(text(after, { areas: ["Altadena"], budgetMax: 850_000 })).toBe("Since your last visit: up to $900,000, was $850,000 · Altadena is new");
    expect(text(after, { areas: ["Altadena", "Burbank"], budgetMax: null })).toBe("Since your last visit: Altadena and Burbank are new");
    expect(text(after, { areas: ["Anywhere in Los Angeles County"], budgetMax: null })).toBe("Since your last visit: Los Angeles County is new");
    expect(text(after, { areas: ["Altadena", "Burbank", "Covina", "Duarte", "Encino"], budgetMax: null })).toBe("Since your last visit: Altadena, Burbank, Covina and 2 more places are new");
  });

  it("says on a card what it was, in a word or two", () => {
    const short = (areas: string[], budgetMax: number | null, now = 900_000) => word({ updatedAt: after, viewedAt: before, was: { areas, budgetMax }, wishes: { budgetMax: now } })?.text;
    expect(short([], 850_000)).toBe("Was up to $850K");
    expect(short(["Altadena"], 1_125_000)).toBe("Was up to $1.125M");
    expect(short(["Altadena"], null)).toBe("Altadena is new");
    expect(short(["Altadena", "Burbank"], null)).toBe("2 new places");
    // The card says "Up to $850K" for both.
    expect(short([], 850_000, 850_400)).toBe("Updated");
    expect(word({ updatedAt: before, viewedAt: after, was: { areas: [], budgetMax: 850_000 } })?.text).toBe("Viewed");
  });
});

describe("checksOf", () => {
  it("say what was checked and until when, and promise no loan", () => {
    const checks = checksOf(buyer({ badges: [badge("PRE_APPROVED")], financing: "CONVENTIONAL" }));
    expect(checks).toHaveLength(1);
    expect([plainSpaces(checks[0]!.title), checks[0]!.verified]).toEqual(["Pre-approved until Feb 22, 2027", true]);
    expect(checks[0]!.text).toContain("still has to be approved");
  });

  it("explain a checked identity too, which says nothing about the money", () => {
    const checks = checksOf(buyer({ badges: [{ ...badge("VERIFIED_IDENTITY"), expiresAt: null }], financing: "CASH" }));
    expect(checks.map(({ text, title }) => [title, text])).toEqual([
      ["Verified identity", "Liber checked a photo ID."], ["Money not verified yet", "This is what Maya says. Ask for proof of funds when you talk."],
    ]);
  });

  it("never let a badge for testing read as checked", () => {
    const checks = checksOf(buyer({ badges: [badge("VERIFIED_FUNDS", true)], financing: "CASH" }));
    expect(checks.map(({ title, verified }) => [plainSpaces(title), verified])).toEqual([["Verified funds (test) until Feb 22, 2027", false], ["Money not verified yet", false]]);
  });

  it("say what to ask for when nothing is checked", () => {
    expect(checksOf(buyer({ financing: "CASH" }))[0]!.text).toBe("This is what Maya says. Ask for proof of funds when you talk.");
    expect(checksOf(buyer({}))[0]!.text).toBe("Maya hasn't said how they will pay. Ask when you talk.");
  });
});

describe("downPaymentText", () => {
  it("sets it beside the budget when that says something", () => {
    const wishes = { budgetMax: 1_250_000 } as BuyerFacts["wishes"];
    expect(downPaymentText(buyer({ downPayment: 250_000, wishes }))).toBe("$250,000, 20% of the top of the budget");
    expect(downPaymentText(buyer({ downPayment: 43_750, wishes }))).toBe("$43,750, 3.5% of the top of the budget");
    expect(downPaymentText(buyer({ downPayment: 1_250_000, wishes }))).toBe("$1,250,000");
    expect(downPaymentText(buyer({ downPayment: 250_000 }))).toBe("$250,000");
    expect(downPaymentText(buyer({ wishes }))).toBe("");
  });
});

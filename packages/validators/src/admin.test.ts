import { describe, expect, it } from "vitest";
import {
  actOnReportInput, approveDocumentInput, approveHomeInput, BADGE_ENDINGS, BUYER_DOCUMENTS, DEAL_ENDINGS, DOCUMENT_REJECTIONS, endBadgeInput, HOME_REJECTIONS, HOME_REVOCATIONS,
  isOurMistake, PROFILE_HIDINGS, reasonOf, reasonText, rejectHomeInput, REPORT_DISMISSALS, restorePersonInput, SELLER_HOLDS, SELLER_REJECTIONS, SUSPENSIONS, suspendPersonInput, wrongPaper,
} from "./admin";
import { BADGES, valuesOf } from "./catalog";

const USER = "0a8f6c1e-2b3d-4c5e-8f90-a1b2c3d4e5f6";
const wrong = (result: { error?: { issues: { message: string; path: PropertyKey[] }[] } }) => result.error?.issues.map(({ message, path }) => [path.join("."), message]);

describe("which paper proves which badge", () => {
  it("has one paper for every badge", () => {
    expect(BUYER_DOCUMENTS.map(({ badge }) => badge).sort()).toEqual([...valuesOf(BADGES)].sort());
  });
});

it("knows which of a home's papers has to be sent again", () => {
  expect(["ID_INVALID", "PAPER_OLD", "PAPER_LOCKED", "ID_WRONG", "PAPER_WRONG"].map(wrongPaper)).toEqual([
    "GOVERNMENT_ID", "PROPERTY_ADDRESS_PROOF", "PROPERTY_ADDRESS_PROOF", "GOVERNMENT_ID", "PROPERTY_ADDRESS_PROOF",
  ]);
  for (const both of ["ID_NAME", "NEW_OWNER", "OTHER", "MISTAKE", ""]) expect([both, wrongPaper(both)]).toEqual([both, undefined]);
});

it("calls the same thing a mistake of ours for a home and for a badge", () => {
  expect([HOME_REVOCATIONS, BADGE_ENDINGS, SELLER_HOLDS].map((list) => list.filter(({ value }) => isOurMistake(value)).length)).toEqual([1, 1, 1]);
  expect([...HOME_REJECTIONS, ...DOCUMENT_REJECTIONS].filter(({ value }) => isOurMistake(value))).toEqual([]);
});

describe("reasons", () => {
  const lists = { BADGE_ENDINGS, DEAL_ENDINGS, DOCUMENT_REJECTIONS, HOME_REJECTIONS, HOME_REVOCATIONS, PROFILE_HIDINGS, REPORT_DISMISSALS, SELLER_HOLDS, SELLER_REJECTIONS, SUSPENSIONS };

  it.each(Object.entries(lists))("in %s are whole sentences that people read as they are", (_, list) => {
    expect(list.at(-1)).toEqual({ label: "Another reason", value: "OTHER" });
    for (const { label } of list.slice(0, -1)) expect(label).toMatch(/^[A-Z].+\.$/);
    expect(new Set(list.map(({ value }) => value)).size).toBe(list.length);
  });

  it("are the chosen sentence and what the admin added", () => {
    expect(reasonText(HOME_REJECTIONS, "PAPER_OLD")).toBe("The bill or tax statement is too old. Send a recent one.");
    expect(reasonText(HOME_REJECTIONS, "PAPER_OLD", "Yours is from 2019.")).toBe("The bill or tax statement is too old. Send a recent one. Yours is from 2019.");
    expect(reasonText(HOME_REJECTIONS, "OTHER", "Call us first.")).toBe("Call us first.");
  });

  it("are found again in what was written, for whoever changes them", () => {
    for (const list of Object.values(lists)) {
      for (const { value } of list) {
        for (const note of value === "OTHER" ? ["Call us first."] : ["", "Call us first."]) expect(reasonOf(list, reasonText(list, value, note))).toEqual({ note, value });
      }
    }
    // Words from before a sentence was worded another way are somebody's own.
    expect(reasonOf(HOME_REJECTIONS, "The statement is too old.")).toEqual({ note: "The statement is too old.", value: "OTHER" });
  });
});

describe("what admins send", () => {
  const home = { propertyId: "cmo1", seen: "PENDING~1" };

  it("needs a reason, and own words for another reason", () => {
    expect(wrong(rejectHomeInput.safeParse(home))).toEqual([["reason", "Choose a reason."]]);
    expect(wrong(rejectHomeInput.safeParse({ ...home, note: "  ", reason: "OTHER" }))).toEqual([["note", "Say why in your own words."]]);
    expect(rejectHomeInput.parse({ ...home, note: " Call us first. ", reason: "OTHER" })).toMatchObject({ note: "Call us first.", reason: "OTHER" });
    expect(rejectHomeInput.parse({ ...home, note: "", reason: "MISTAKE" })).toMatchObject({ note: undefined, reason: "MISTAKE" });
    // A reason from another list is none.
    expect(wrong(suspendPersonInput.safeParse({ reason: "PAPER_OLD", userId: USER }))).toEqual([["reason", "Choose a reason."]]);
    expect(endBadgeInput.safeParse({ badgeId: "b1", reason: "ASKED" }).success).toBe(true);
  });

  it("says what the admin was looking at", () => {
    expect(wrong(approveHomeInput.safeParse({ propertyId: "cmo1" }))).toEqual([["seen", "Open this page again."]]);
    expect(approveHomeInput.parse({ ...home, show: "homes" }).show).toBe("homes");
    expect(approveHomeInput.parse({ ...home, show: "" }).show).toBeUndefined();
    expect(approveHomeInput.safeParse({ ...home, show: "elsewhere" }).success).toBe(false);
  });

  it("needs the day a document says, or somebody's word that it says none", () => {
    const document = { documentId: "d1", seen: "PENDING" };
    expect(approveDocumentInput.parse({ ...document, validUntil: "2027-03-31" })).toEqual({ ...document, validUntil: "2027-03-31" });
    expect(approveDocumentInput.parse({ ...document, noDate: "on", validUntil: "" })).toEqual({ ...document, validUntil: undefined });
    for (const fields of [document, { ...document, validUntil: "" }]) {
      expect(wrong(approveDocumentInput.safeParse(fields))).toEqual([["validUntil", "Enter the date it says, or check that it says none."]]);
    }
    expect(wrong(approveDocumentInput.safeParse({ ...document, validUntil: "2027-02-30" }))).toEqual([["validUntil", "Enter a day of the calendar."]]);
    expect(approveDocumentInput.parse({ ...document, covers: "$850k", noDate: "on" })).toMatchObject({ covers: 850_000 });
    expect(wrong(approveDocumentInput.safeParse({ ...document, covers: "850", noDate: "on" }))).toEqual([["covers", "Enter the full price, like 850,000."]]);
  });

  it("says which suspension is lifted", () => {
    expect(wrong(restorePersonInput.safeParse({ userId: USER }))).toEqual([["seen", "Open this page again."]]);
    expect(restorePersonInput.safeParse({ seen: "SUSPENDED~1", userId: USER }).success).toBe(true);
  });

  it("needs at least one step for a report", () => {
    const report = { reason: "MESSAGES", reportId: USER, seen: "OPEN" };
    expect(wrong(actOnReportInput.safeParse(report))).toEqual([["steps", "Choose at least one step."]]);
    expect(actOnReportInput.parse({ ...report, steps: ["SUSPEND", "HIDE"] }).steps).toEqual(["HIDE", "SUSPEND"]);
  });

  it("takes for each step of a report a reason that goes with it", () => {
    const report = { reportId: USER, seen: "OPEN" };
    expect(actOnReportInput.parse({ ...report, reason: "CONTACT_DETAILS", steps: "HIDE_PROFILE" })).toMatchObject({ reason: "CONTACT_DETAILS", steps: ["HIDE_PROFILE"] });
    expect(wrong(actOnReportInput.safeParse({ ...report, reason: "MESSAGES", steps: "HIDE_PROFILE" }))).toEqual([["reason", "Choose a reason."]]);
    expect(wrong(actOnReportInput.safeParse({ ...report, reason: "CONTACT_DETAILS", steps: "SUSPEND" }))).toEqual([["reason", "Choose a reason."]]);
    expect(wrong(actOnReportInput.safeParse({ ...report, reason: "OTHER", steps: "HIDE_PROFILE" }))).toEqual([["note", "Say why in your own words."]]);
    // One reason can't fit both.
    expect(wrong(actOnReportInput.safeParse({ ...report, reason: "CONTACT_DETAILS", steps: ["HIDE_PROFILE", "SUSPEND"] }))).toEqual([["steps", "Choose one step."]]);
  });
});

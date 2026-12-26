import { describe, expect, it } from "vitest";
import { hasContactDetails, INVITE_NOTE_MAX, inviteText, NO_CONTACT_DETAILS, newInviteInput, OPENINGS } from "./invite";

const invite = { buyerProfileId: "profile", homeId: "home", opening: OPENINGS[0].value };

describe("the words of an invite", () => {
  it("greets the buyer and puts the seller's own words behind the opening", () => {
    expect(inviteText({ name: "Maya", opening: "SELLER_PRIVATE_VIEWING" })).toBe("Hi Maya, I think this home could suit you. Would you like to come and see it?");
    expect(inviteText({ name: "Maya", note: " The roof is new. ", opening: "SELLER_TIMING_AND_PLANS" }))
      .toBe("Hi Maya, would this home fit what you're looking for, and your timing?\n\nThe roof is new.");
    expect(inviteText({ name: "Member", opening: "SELLER_NEXT_STEPS" })).toMatch(/^Hi, would you/);
  });

  it("needs a home and an opening from the list, and a note is optional but has an end", () => {
    expect(newInviteInput.parse({ ...invite, note: "  " }).note).toBeUndefined();
    expect(newInviteInput.parse({ ...invite, note: "é".repeat(INVITE_NOTE_MAX) }).note).toHaveLength(INVITE_NOTE_MAX);
    expect(newInviteInput.safeParse({ ...invite, note: "a".repeat(INVITE_NOTE_MAX + 1) }).error?.issues[0].message).toBe("Keep it to 500 characters.");
    expect(newInviteInput.safeParse({ ...invite, homeId: undefined }).error?.issues[0].message).toBe("Choose a home.");
    expect(newInviteInput.safeParse({ ...invite, opening: "MADE_UP" }).error?.issues[0].message).toBe("Choose how to begin.");
    expect(newInviteInput.safeParse({ ...invite, note: "Call (626) 555-0123" }).error?.issues[0].message).toBe(NO_CONTACT_DETAILS);
  });
});

describe("contact details in a note", () => {
  it.each([
    "abel@example.com", "Write to abel.arden+home@mail.example.org", "abel at example dot com", "abel (at) example (dot) com", "I'm @abel_homes on there",
    "https://example.com/tour", "see www.example", "More on teamgrove.com", "mylink.ly/abc", "(626) 555-0123", "626-555-0123", "call 6265550123 today", "626 555 0123", "+49 170 1234567",
  ])("finds %s", (text) => { expect(hasContactDetails(text)).toBe(true); });

  it.each([
    "Built in 1948, 1,250 sqft on a 7,500 sqft lot.", "Asking $1,150,000. HOA is $320.50 a month.", "New roof 2021, new kitchen 2023.", "We are at the end of a cul-de-sac.",
    "Open to a 30-45 day close.", "Two rooms.Great light.", "It is 800-1200 sqft depending on how you count.", "Pasadena, CA 91104-1234", "Call it a fixer if you like.",
  ])("leaves %s alone", (text) => { expect(hasContactDetails(text)).toBe(false); });
});

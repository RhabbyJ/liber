import { describe, expect, it } from "vitest";
import { cleanEmail, codeFrom, likelyEmail, passwordProblem } from "./account";

describe("an address", () => {
  it.each([
    ["  Maya.Rivera+Homes@Example.COM ", "maya.rivera+homes@example.com"],
    ["o'neil@mail.example.co.uk", "o'neil@mail.example.co.uk"],
  ])("is compared without case and spaces: %s", (typed, stored) => expect(cleanEmail(typed)).toBe(stored));

  it.each(["", "maya", "maya@", "@example.com", "maya@example", "maya@example.", "maya@exa mple.com", "maya@@example.com", "maya@example..com", "a@b.c", "a@x.com,b@x.com", "Maya <maya@example.com>", `${"a".repeat(250)}@example.com`])(
    "is not one: %s", (typed) => expect(cleanEmail(typed)).toBeNull(),
  );

  it.each([
    ["maya@gmial.com", "maya@gmail.com"], ["maya@gmail.con", "maya@gmail.com"], ["maya@gmal.com", "maya@gmail.com"], ["maya@gmaill.com", "maya@gmail.com"],
    ["maya@hotmial.com", "maya@hotmail.com"], ["Maya@Yaho.com", "maya@yahoo.com"], ["maya@icloud.co", "maya@icloud.com"],
  ])("with a slip in it is asked about: %s", (typed, meant) => expect(likelyEmail(typed)).toBe(meant));

  it.each(["maya@gmail.com", "maya@mail.com", "maya@example.com", "maya@ymail.com", "maya@gmx.com", "maya@liber.test", "maya@"])(
    "without one is left alone: %s", (typed) => expect(likelyEmail(typed)).toBeNull(),
  );
});

describe("a new password", () => {
  it("has twelve characters, counted the way people count", () => {
    expect(passwordProblem("")).toBe("Use at least 12 characters.");
    expect(passwordProblem("elevenchars")).toBe("Use at least 12 characters.");
    expect(passwordProblem("twelve chars")).toBeNull();
    expect(passwordProblem("🏡🏡🏡🏡🏡🏡")).toBe("Use at least 12 characters.");
  });

  it("is not longer than what is really checked", () => {
    expect(passwordProblem("a".repeat(72))).toBeNull();
    expect(passwordProblem("a".repeat(73))).toBe("That's too long. Use fewer characters.");
    expect(passwordProblem("é".repeat(37))).toBe("That's too long. Use fewer characters.");
  });
});

describe("a code", () => {
  it.each([
    ["12345678", "12345678"], [" 1234 5678 ", "12345678"], ["1234-5678", "12345678"], ["Your LiberDoor code is 04821397. It works for 60 minutes.", "04821397"],
    ["liber.example 2026: 0482 1397", "04821397"], ["１２３４５６７８", "12345678"], ["12a34", "1234"], ["123456789", "12345678"], ["", ""], ["no digits", ""],
  ])("is found in %j", (text, code) => expect(codeFrom(text)).toBe(code));
});

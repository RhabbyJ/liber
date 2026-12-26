import { describe, expect, it } from "vitest";
import { caretAfterDigits, groupDigits, parseWholeNumber, staysAsTyped } from "./number-input";

describe("number input", () => {
  it.each([
    ["1250000", "1250000"], ["$1,250,000", "1250000"], ["1,250,000.00", "1250000"], ["850k", "850000"],
    ["1.25M", "1250000"], ["007", "7"], ["0", "0"], ["", ""], ["abc", ""], ["12a3", "123"], ["1.", "1"],
    ["1.850", "1850"], ["1.250.000", "1250000"], ["$1.250.000,00", "1250000"], ["1,250.50", "1250"], ["2.5", "2"],
    ["1,2m", "1200000"], ["1,25 mil", "1250000"], ["1.2 million", "1200000"], ["850 thousand", "850000"], ["925,000.00 USD", "925000"], ["$925,000.00.", "925000"],
    ["$350.00/month", "350"], ["350 monthly", "350"], ["1,250,000 USD", "1250000"],
  ])("reads %j as %j", (typed, digits) => expect(parseWholeNumber(typed)).toBe(digits));

  it("leaves alone what is still being typed, and groups everything else at once", () => {
    for (const [typed, shown, digits] of [["1,", "1", "1"], ["1,2", "1,", "1"], ["1.2 mill", "1.2 mil", "1200000"], ["850 th", "850 t", "850"]] as const) expect([typed, staysAsTyped(typed, shown, digits)]).toEqual([typed, true]);
    for (const [typed, shown, digits] of [["1,25", "1,250", "1250"], ["1,2500", "1,250", "1250"], ["$1,250,000", "", ""], ["1250", "125", "125"]] as const) expect([typed, staysAsTyped(typed, shown, digits)]).toEqual([typed, false]);
  });

  it("groups digits and keeps an empty box empty", () => {
    expect(groupDigits("1250000")).toBe("1,250,000");
    expect(groupDigits("")).toBe("");
  });

  it("keeps the caret behind the digit that was just typed", () => {
    expect(caretAfterDigits("1,250,000", 4)).toBe(5);
    expect(caretAfterDigits("1,250,000", 0)).toBe(0);
    expect(caretAfterDigits("12", 9)).toBe(2);
  });
});

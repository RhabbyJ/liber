import { describe, expect, it } from "vitest";
import {
  amountText, bpsText, caretIn, centsText, COMMISSION, daysText, daysUpTo, MONEY, monthsText, RATE, readIn, regrouped, SHARE, typedAmount, typedBps, typedCents, typedDays, typedMonths, typedOn, unitBehind,
  YEARS, type Kind, type Typing,
} from "./typed";

const each = <T>(read: (text: string) => T, texts: string[]) => texts.map((text) => read(text));

describe("what people type into a letter", () => {
  it("is money in every usual spelling, to the cent", () => {
    expect(each(typedCents, ["1,250,000", "$1250000", "1 250 000", "1.2M", "1.15m", "850k", "850 thousand", "1.2 million", "$1,250,000.50", "12.5", "7 dollars", " 0 ", ".5"]))
      .toEqual([125_000_000, 125_000_000, 125_000_000, 120_000_000, 115_000_000, 85_000_000, 85_000_000, 120_000_000, 125_000_050, 1_250, 700, 0, 50]);
    // As most of the world writes it.
    expect(each(typedCents, ["1.250.000", "1.250.000,50", "1 250 000,5", "850.000", "1,2M", "1.250M", "1250000 $"]))
      .toEqual([125_000_000, 125_000_050, 125_000_050, 85_000_000, 120_000_000, 125_000_000, 125_000_000]);
    expect(each(typedCents, ["", "  "])).toEqual([null, null]);
    expect(each(typedCents, ["a lot", "12,50", "-5", "1.2345", "20%", "850kk", "1.250,000"])).toEqual(Array(7).fill(undefined));
  });

  it("is a share of the price or a sum, whichever makes sense", () => {
    expect(each(typedAmount, ["20%", "20", "2.5 %", "17.39%", "3 percent", "100", "101", "$20", "230,000", "250k", "$1.2M"])).toEqual([
      { bps: 2_000 }, { bps: 2_000 }, { bps: 250 }, { bps: 1_739 }, { bps: 300 }, { bps: 10_000 }, { cents: 10_100 }, { cents: 2_000 }, { cents: 23_000_000 },
      { cents: 25_000_000 }, { cents: 120_000_000 },
    ]);
    expect(each(typedAmount, ["2,5", "2,5%", ",5%", "230.000", "1,250"])).toEqual([{ bps: 250 }, { bps: 250 }, { bps: 50 }, { cents: 23_000_000 }, { cents: 125_000 }]);
    expect(each(typedAmount, ["", "120%", "half", "20%%", "$20%"])).toEqual([null, undefined, undefined, undefined, undefined]);
    expect(each(typedBps, ["6.5", "6,5", "6.5%", "", "101", "six"])).toEqual([650, 650, 650, null, undefined, undefined]);
    // A loan's rate comes in eighths of a percent.
    expect(typedBps("6.125", { fine: true })).toBe(612.5);
  });

  it("is a number of days, weeks or years", () => {
    expect(each(typedDays, ["45", "45 days", "45 calendar days", "2 weeks", "1 month", "17d", "none", "waived"])).toEqual([45, 45, 45, 14, 30, 17, null, null]);
    // Business days take longer than days, and nothing at all is no answer.
    expect(each(typedDays, ["", "10 business days", "soon", "4.5", "-3", "30 years"])).toEqual(Array(6).fill(undefined));
    expect(each(typedMonths, ["30", "30 years", "360 months", "5.5", "5,5", "18 mo", ""])).toEqual([360, 360, 360, 66, 66, 18, null]);
    expect(each(typedMonths, ["0", "51", "601 months", "5.3", "long"])).toEqual(Array(5).fill(undefined));
  });

  it("comes back the way it is written", () => {
    expect([centsText(125_000_050), centsText(125_000_000), centsText(5), centsText(null)]).toEqual(["1,250,000.50", "1,250,000", "0.05", ""]);
    expect([amountText({ bps: 1_739 }), amountText({ cents: 23_000_000 }), amountText(null), bpsText(650), bpsText(612.5), daysText(30), monthsText(360), monthsText(66)])
      .toEqual(["17.39%", "$230,000", "", "6.5%", "6.125%", "30", "30", "66 months"]);
    for (const cents of [1, 99, 100, 123_456, 125_000_050]) expect(typedCents(centsText(cents))).toBe(cents);
    for (const months of [6, 12, 66, 360]) expect(typedMonths(monthsText(months))).toBe(months);
  });

  it("gets its commas while it is typed, and the caret stays where it was", () => {
    expect(["1250000", "$2300", "1200.", "1200.5", "0045", "1.2M", "20%", ""].map((text) => regrouped(text))).toEqual(["1,250,000", "$2,300", "1,200.", "1,200.5", "45", "1.2M", "20%", ""]);
    // One key more, one key less, and a comma that somebody types.
    expect([regrouped("1,2500", "1,250"), regrouped("1,25", "1,250"), regrouped("6,", "6"), regrouped("6,5", "6,"), regrouped("6,50", "6,5")]).toEqual(["12,500", "125", "6,", "6,5", "6,50"]);
    expect([caretIn("1,250,000", "1250"), caretIn("1,200.", "1200."), caretIn("$2,300", "$2"), caretIn("125", "")]).toEqual([5, 6, 2, 0]);
  });
});

describe("a field somebody types into", () => {
  /** What the field shows and what the letter says, one key after the other. "<" is Backspace. */
  const typing = <T>(kind: Kind<T>, from: T | null, keys: string, start = kind.write(from)) => {
    let now: Typing<T> = { from, text: start, value: from };
    return [...keys].map((key) => { now = typedOn(kind, now, key === "<" ? now.text.slice(0, -1) : now.text + key); return now; });
  };
  /** The same for somebody who types over what is there. */
  const last = <T>(kind: Kind<T>, from: T | null, keys: string) => typing(kind, from, keys, "").at(-1)!;
  const isRead = <T>(kind: Kind<T>, now: Typing<T>) => readIn(kind, now) !== undefined;
  const inspection = daysUpTo(365, { none: true });

  it("is understood after every key", () => {
    expect(typing(MONEY, null, "1150000<5").map(({ text, value }) => [text, value])).toEqual([
      ["1", 100], ["11", 1_100], ["115", 11_500], ["1,150", 115_000], ["11,500", 1_150_000], ["115,000", 11_500_000], ["1,150,000", 115_000_000], ["115,000", 11_500_000], ["1,150,005", 115_000_500],
    ]);
    expect(last(SHARE, null, "$26000")).toMatchObject({ text: "$26,000", value: { cents: 2_600_000 } });
    expect(typing(MONEY, null, "1.2M").map(({ value }) => value)).toEqual([100, 100, 120, 120_000_000]);
    expect(last(MONEY, null, "1,150,000").value).toBe(115_000_000);
  });

  it("says its unit and its sign once", () => {
    expect([monthsText(360), monthsText(18), "5.5", "30 years", "none", ""].map((text) => unitBehind(text, YEARS.unit))).toEqual(["years", undefined, "years", undefined, undefined, undefined]);
    expect(typing(MONEY, null, "$1250").map(({ text }) => text)).toEqual(["", "1", "12", "125", "1,250"]);
    expect(typedOn(MONEY, { from: null, text: "", value: null }, "$ 850,000.00", true)).toMatchObject({ text: "850,000.00", value: 85_000_000 });
    expect(caretIn("2,300", "$2")).toBe(1);
  });

  it("takes a comma for a point where one is meant: 6,5 is not 65", () => {
    expect([last(RATE, null, "6,5").value, last(RATE, null, "6,25%").value, last(COMMISSION, null, "2,5").value, last(YEARS, null, "7,5").value]).toEqual([650, 625, { bps: 250 }, 90]);
    expect(last(COMMISSION, null, "25,000").value).toEqual({ cents: 2_500_000 });
    expect(typedOn(MONEY, { from: null, text: "", value: null }, "1.250.000", true)).toMatchObject({ text: "1.250.000", value: 125_000_000 });
  });

  it("changes nothing with words that nobody can read", () => {
    const business = typing(inspection, 17, "<<10 business days").at(-1)!;
    expect([business.text, business.value, isRead(inspection, business)]).toEqual(["10 business days", 17, false]);
    expect(typing(MONEY, 115_000_000, "x").at(-1)!.value).toBe(115_000_000);
  });

  it("gives up a contingency only when somebody says so, not when a field is emptied", () => {
    const emptied = typing(inspection, 17, "<<").at(-1)!;
    expect([emptied.text, emptied.value, isRead(inspection, emptied)]).toEqual(["", 17, false]);
    expect(last(inspection, 17, "none").value).toBeNull();
    expect([last(inspection, 17, "0"), last(inspection, 17, "400")].map((now) => [now.value, isRead(inspection, now)])).toEqual([[17, false], [17, false]]);
    // Where there was none before, an empty field still says none.
    const back = typing(inspection, null, "7<").at(-1)!;
    expect([back.value, isRead(inspection, back)]).toEqual([null, true]);
    // The closing has no "none": empty is a field that still has to be filled in.
    expect(typing(daysUpTo(90), 30, "<<").at(-1)!.value).toBeNull();
  });

  it("says what is wrong with what somebody typed", () => {
    const wrong = <T>({ wrong: say }: Kind<T>, text: string) => (typeof say === "function" ? say(text) : say);
    expect([wrong(inspection, "soon"), wrong(inspection, "400"), wrong(daysUpTo(90, { tooMany: "Closing can be 90 days away at most." }), "120"), wrong(daysUpTo(90), "x")]).toEqual([
      "Enter the days, or choose None.", "365 days is the most.", "Closing can be 90 days away at most.", "Enter a number of days, like 30.",
    ]);
    expect([wrong(RATE, "65"), wrong(RATE, "six")]).toEqual(["50% is the most.", "Enter a rate like 6.25%."]);
    expect([MONEY.read("100,000,000.01"), MONEY.read("100M"), SHARE.read("200M"), RATE.read("50.1"), RATE.read("50")]).toEqual([undefined, 10_000_000_000, undefined, undefined, 5_000]);
  });
});

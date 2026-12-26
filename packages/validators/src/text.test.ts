import { describe, expect, it } from "vitest";
import { hasSomething } from "./plain";
import { optionalText, plainText } from "./text";

const problem = (schema: ReturnType<typeof plainText>, value: unknown) => {
  const { error } = schema.safeParse(value);
  return error?.issues[0]?.message;
};

describe("plain text", () => {
  it("is trimmed, with one kind of line break and one way to write a letter", () => {
    expect(plainText(20).parse("  one\r\ntwo\rthree \n")).toBe("one\ntwo\nthree");
    expect(plainText(20).parse("Jose\u0301")).toBe("José");
  });

  it("counts what people see as one, and says so when it is too long", () => {
    expect(plainText(3).parse("🏡🏡🏡")).toBe("🏡🏡🏡");
    expect(problem(plainText(3), "🏡🏡🏡🏡")).toBe("Keep it to 3 characters.");
    expect(problem(plainText(1_200, { tooLong: "Shorter, please." }), "x".repeat(1_201))).toBe("Shorter, please.");
  });

  it("needs something to read in it, and not only characters that nobody sees", () => {
    for (const nothing of ["", "  \n ", "\u200b\u200d", "\u2800", "\u3164", "\u202e \u2066", "\ufeff", undefined, 7]) {
      expect(problem(plainText(10), nothing), JSON.stringify(nothing)).toBe("Write something first.");
    }
    // A joined emoji keeps the characters that hold it together.
    for (const something of ["a", "👩‍👩‍👧", "‏שלום"]) {
      expect(hasSomething(something)).toBe(true);
      expect(plainText(10).parse(something)).toBe(something);
    }
    expect(problem(plainText(10), "a\u0000b")).toMatch(/can't be saved/);
    expect(problem(plainText(10), "a\ud83c")).toMatch(/can't be saved/);
  });

  it("may be left out where it is not asked for", () => {
    for (const nothing of ["", " \u200b ", null, undefined]) expect(optionalText(10).parse(nothing)).toBeUndefined();
    expect(optionalText(10).parse(" a ")).toBe("a");
    expect(optionalText(3).safeParse("abcd").success).toBe(false);
  });
});

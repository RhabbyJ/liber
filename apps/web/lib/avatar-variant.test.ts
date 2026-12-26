import { describe, expect, it } from "vitest";
import { avatarColorIndex, avatarColorNames, avatarInitials, avatarVariant } from "./avatar-variant";

describe("the color of somebody's initials", () => {
  it("is the stored one, everywhere the same", () => {
    avatarColorNames.forEach((_, color) => expect(avatarColorIndex(avatarVariant(color), "any id")).toBe(color));
    expect(avatarColorIndex("avatarka:animals:31", "any id")).toBe(7);
  });

  it("comes from the id for somebody without one, and stays", () => {
    for (const stored of [null, undefined, "", "cat:purple:1", "avatarka:animals:-1", "avatarka:https://example.com/avatar.svg:0"]) {
      expect(avatarColorIndex(stored, "buyer-user-id")).toBe(avatarColorIndex(null, "buyer-user-id"));
    }
    const colors = new Set(Array.from({ length: 200 }, (_, index) => avatarColorIndex(null, `person ${index}`)));
    expect(colors.size).toBe(avatarColorNames.length);
  });
});

describe("avatar initials", () => {
  it.each([
    ["Bluebell Porch", "BP"], ["Julie P. #7C4E2A91B6D0", "JP"], ["Member #13EBA1C854A3", "M"], ["maple", "M"], ["Mary-Jane van Dyke", "MD"], ["Bartholomew-Alexander Konstantinopolsky-Featherstone", "BK"], ["John Smith Jr.", "JS"], ["Bluebell P.", "BP"],
    ["Ana Ruiz (Contractor)", "AR"], ["jane.doe@example.com", "JD"], ["3rd Street Loft", "3L"], ["Émile Zola", "ÉZ"], ["E\u0301mile Zola", "ÉZ"],
    ["山田 太郎", "山"], ["محمد علي", "م"], ["", ""], [null, ""],
  ])("%s -> %s", (name, initials) => expect(avatarInitials(name)).toBe(initials));
});

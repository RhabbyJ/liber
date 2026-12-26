import { expect, it } from "vitest";
import { isFewEmoji } from "./emoji";

it("knows one to three emoji that stand alone, however many characters each of them is made of", () => {
  for (const text of ["❤️", "👍", "👍🏽", "🏡🎉", "😀 😀 😀", "👩‍💻", "👩🏽‍❤️‍👨🏻", "🏳️‍🌈", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "🇺🇸", "🇺🇸🇫🇷🇩🇪", "1️⃣", "☝🏽", " 🎉\n"]) expect(isFewEmoji(text), text).toBe(true);
});

it("leaves everything else in its bubble", () => {
  for (const text of ["", "Hi 👍", "😀😀😀😀", "4", "123", "#", "©", "™", "❤", "ok", "🇺🇸🇫🇷🇩🇪🇮🇹", "🏡 10 AM"]) expect(isFewEmoji(text), text).toBe(false);
});

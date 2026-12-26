const TONE = "[\\u{1F3FB}-\\u{1F3FF}]";
/** One picture: a flag, a key like "1️⃣", or an emoji in its color, also one that is joined from several ("👩‍💻"). */
const PICTURE = [
  "\\p{Regional_Indicator}{2}",
  "[0-9#*]\\uFE0F?\\u20E3",
  `(?:\\p{Emoji_Presentation}|\\p{Extended_Pictographic}(?=\\uFE0F|\\u200D|${TONE}))${TONE}?\\uFE0F?[\\u{E0020}-\\u{E007F}]*(?:\\u200D\\p{Extended_Pictographic}${TONE}?\\uFE0F?)*`,
].join("|");
const FEW = new RegExp(`^(?:(?:${PICTURE})\\s*){1,3}$`, "u");

/** One to three emoji and nothing else: they stand large and without a bubble, as in every messenger. */
export const isFewEmoji = (text: string) => FEW.test(text.trim());

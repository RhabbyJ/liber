import { charactersOf, publicNamePreview } from "./public-identity";

/** The background behind the initials, `--avatar-color-N` in the styles. Another number or order would recolor every account. */
export const avatarColorNames = ["Slate", "Lagoon", "Harbor", "Iris", "Orchid", "Rose", "Terracotta", "Violet"] as const;

/** As the database keeps it, from the time when the site drew animals. New accounts get a number from 0 to 31, four for each color. */
export const avatarVariant = (color: number) => `avatarka:animals:${color}`;

/** Somebody without a stored one always gets the same color from their id. */
export function avatarColorIndex(stored: string | null | undefined, userId: string) {
  const [, number] = /^avatarka:animals:(\d+)$/.exec(stored ?? "") ?? [];
  return (number ? Number(number) : hash(userId)) % avatarColorNames.length;
}

function hash(text: string) {
  let sum = 2166136261;
  for (let at = 0; at < text.length; at += 1) sum = Math.imul(sum ^ text.charCodeAt(at), 16777619);
  return sum >>> 0;
}

const letterOrDigit = /[\p{L}\p{N}]/u;
const caselessScript = /^[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Arabic}\p{Script=Hebrew}]/u;

/**
 * The first letters of the first and the last word ("Bluebell Porch" is "BP"), or one for a single word and for writing without
 * capitals. Of a full name the letters that other people see behind the public one: "Ana Ruiz-Featherstone Jr." is "AR".
 */
export function avatarInitials(name: string | null | undefined) {
  // A public name can end in a code ("Julie P. #7C4E2A91B6D0"), which is no name.
  const plain = (name ?? "").normalize("NFC").trim().replace(/\s#[A-Za-z0-9]+$/u, "").replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, " ");
  const words = (plain.includes("@") && !/\s/.test(plain) ? plain.split("@")[0]! : publicNamePreview(plain) ?? plain).split(/[\s._\-\u2013\u2014]+/).filter((word) => letterOrDigit.test(word));
  const initialOf = (word: string) => charactersOf(word).find((character) => letterOrDigit.test(character)) ?? "";
  if (!words.length) return "";
  const first = initialOf(words[0]!);
  if (words.length === 1 || caselessScript.test(first)) return first.toLocaleUpperCase("en-US");
  // Not in the reader's language, or the server and the browser would disagree about a Turkish "i".
  return `${first}${initialOf(words.at(-1)!)}`.toLocaleUpperCase("en-US");
}

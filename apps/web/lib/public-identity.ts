// Each word starts with a letter; combining marks may follow letters only and are
// capped so a public name cannot render as stacked "zalgo" text.
const signupNamePart = /^\p{L}\p{M}{0,4}(?:\p{L}\p{M}{0,4}|['’.-])*$/u;
const title = /^(?:dr|mr|mrs|ms)\.?$/iu;
const generationalSuffix = /^(?:jr|sr|ii|iii|iv)\.?$/iu;
// Firefox 111-124 are inside Next.js's supported range but lack Intl.Segmenter.
const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

export function normalizeSignupName(value: string): string | null {
  const normalized = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  return normalized.length <= 160 && normalized.split(" ").every((part) => signupNamePart.test(part)) ? normalized : null;
}

/** Most people have forgotten their last name here. Some have none. */
export const isOneWord = (name: string) => !/\S\s+\S/u.test(name);
/** Said once. Whoever sends the name again has no other. */
export const ASK_LAST_NAME = "Add your last name, if you have one.";

/** One for each that people see, also when it is made of several signs. */
export function charactersOf(text: string) {
  return graphemes ? Array.from(graphemes.segment(text), ({ segment }) => segment) : Array.from(text);
}

// The same everywhere, or the server and the browser would disagree about a Turkish "i".
const capital = (letter: string) => letter.toLocaleUpperCase("en-US");

/** What other people read: "Maya R." for "maya rivera", and a name of one word as it is. */
export function publicNamePreview(value: string): string | null {
  const parts = normalizeSignupName(value)?.split(" ");
  if (!parts) return null;
  // "Dr. John Smith Jr." is John S. Of "Dr. Smith" both words stay, or everybody would read the last name.
  if (parts.length > 2 && generationalSuffix.test(parts.at(-1)!)) parts.pop();
  if (parts.length > 2 && title.test(parts[0]!)) parts.shift();
  const [initial = "", ...rest] = charactersOf(parts[0]!);
  const first = capital(initial) + rest.join("");
  return parts.length > 1 ? `${first} ${capital(charactersOf(parts.at(-1)!)[0]!)}.` : first;
}

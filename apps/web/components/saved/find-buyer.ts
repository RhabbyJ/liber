/** Lower case, without accents and punctuation, in any alphabet: notes are written in whatever language somebody thinks in. */
const wordsOf = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

type Findable = { note: string | null; person: { code: string; name: string } };

/** Finds a buyer by what somebody remembers: every typed word begins one of the words of the name, the code or their own note. */
export function findsBuyer(typed: string) {
  const asked = wordsOf(typed);
  return ({ note, person }: Findable) => {
    const words = wordsOf(`${person.name} ${person.code} ${note ?? ""}`);
    return asked.every((part) => words.some((word) => word.startsWith(part)));
  };
}

import { ANY_UNIT_WORD, unitText, withWholeNumber } from "@liber/validators";
import { namesIn, plainText } from "./area-search";
import type { Area } from "./areas";

/** An address in the boxes of a form. */
export type TypedAddress = { city: string; street: string; unit: string; zip: string };

const SUFFIXES: Record<string, string> = {
  alley: "Aly", av: "Ave", avenue: "Ave", boulevard: "Blvd", circle: "Cir", court: "Ct", drive: "Dr", highway: "Hwy", lane: "Ln", parkway: "Pkwy", place: "Pl",
  plaza: "Plz", road: "Rd", square: "Sq", street: "St", terrace: "Ter", trail: "Trl", way: "Way",
};
const SHORT_SUFFIXES = new Set([...Object.values(SUFFIXES).map((word) => word.toLowerCase()), "loop", "path", "row", "walk"]);
const DIRECTIONS: Record<string, string> = {
  east: "E", north: "N", northeast: "NE", northwest: "NW", south: "S", southeast: "SE", southwest: "SW", west: "W",
};
const SHORT_DIRECTIONS = new Set(Object.values(DIRECTIONS).map((word) => word.toLowerCase()));
const REGION = /[\s,]+(?:usa|united states|ca|calif|california)$/i;
/** "#4", "Apt. 4b", "Unit #12". */
const UNIT = new RegExp(`[\\s,]+((?:#|(?:${ANY_UNIT_WORD})\\b\\.?\\s*#?)\\s*[\\w-]+)`, "gi");
/** Units without such a word: "Rear house", "PH 2", "4B". */
const ODD_UNIT = /^(?:(?:back|bldg|building|fl|floor|front|lower|penthouse|ph|rear|upper)\b.*|\d+[a-z]?|[a-z])$/i;

const plain = (word: string) => word.toLowerCase().replace(/\.$/, "");
const isSuffix = (word: string) => plain(word) in SUFFIXES || SHORT_SUFFIXES.has(plain(word));
const isDirection = (word = "") => plain(word) in DIRECTIONS || SHORT_DIRECTIONS.has(plain(word));
/** The first word behind the number, which can be "1234 1/2". */
const afterNumber = (words: string[]) => (/^\d+\/\d+$/.test(words[1] ?? "") ? 2 : 1);
/** "ap" or "unit #": somebody is still typing it, so it is no town. */
function beginsUnit(text: string) {
  const word = plain(text.replace(/[\s#]+$/, ""));
  return !word || (word.length > 1 && ANY_UNIT_WORD.split("|").some((unit) => unit.startsWith(word)));
}

/** "1248 North Lake Avenue" the way signs, letters and listings write it: "1248 N Lake Ave". */
export function shortStreet(street: string) {
  const words = street.trim().split(/\s+/);
  const [first, last] = [afterNumber(words), words.length - 1];
  const direction = (index: number) => DIRECTIONS[words[index]!.toLowerCase()];
  return words.map((word, index) => {
    // "1200 North Street" and "10 Court Street" are names, "1200 North Broadway" is a direction.
    if (index === first && direction(index) && last > first && (last > first + 1 || !isSuffix(words[last]!))) return direction(index);
    if (index === last && index > first + 1 && direction(index) && isSuffix(words[index - 1]!)) return direction(index);
    const ends = index === last || (index === last - 1 && direction(last));
    return ends && index > first ? SUFFIXES[word.toLowerCase()] ?? word : word;
  }).join(" ");
}

/** An address that does not begin with its number. Pasted text can have a space in front. */
export const lacksNumber = (text: string) => /^\s*[^\s\d]/.test(text);

/** Whether somebody is typing a street address: a number, then the beginning of a name. */
export const looksLikeAddress = (text: string) => /^\s*\d+\S*\s+.*\p{L}{2}/u.test(text);

/** A number and a name. "100 S" is still waiting for one. */
const isStreet = (text: string) => /^\d/.test(text) && text.split(" ").slice(1).some((word) => /\p{L}/u.test(word) && !isDirection(word));

/** The towns around Lancaster, by their first word. */
const HAS_10TH_ST_W = /^(?:lake|lancaster|leona|littlerock|llano|palmdale|pearblossom|quartz|sun)$/i;

/**
 * The last word of a street without a comma behind it. "10th St W" and "10th St E" are two streets around Lancaster, so there
 * the direction belongs to a street that is a number and has none in front. Elsewhere it begins a town, as in South Gate. -1 when
 * nothing says where the street ends: "W Plaza del Amo" and "N Avenue 57" only begin with such a word.
 */
function endOfStreet(words: string[]) {
  const first = afterNumber(words);
  const name = words.findIndex((word, index) => index >= first && !isDirection(word));
  const end = words.map((word, index) => index > name && isSuffix(word)).lastIndexOf(true);
  const [next, afterNext] = [words[end + 1], words[end + 2]];
  if (end < 0) return end;
  if (/^(?:highway|hwy)$/i.test(words[end]!) && /^(?:state|us)$/i.test(words[end - 1]!) && /^\d+$/.test(next ?? "")) return end + 1;
  const isNumbered = name === first && end === name + 1 && /^\d+(?:st|nd|rd|th)$/i.test(words[name]!);
  return isNumbered && isDirection(next) && HAS_10TH_ST_W.test(afterNext ?? "") ? end + 1 : end;
}

/** Streets named after a town begin with such a word: "1200 Via Pasadena". */
const BEGINS_NAME = /^(?:via|calle|camino|paseo|avenida|avenue|rue)$/i;

/** How many words of this street are the town that is known to stand behind it: 2 in "1234 Broadway Los Angeles". */
function wordsOfTown(words: string[], known: string) {
  const count = known.trim() ? known.trim().split(/\s+/).length : 0;
  const rest = words.slice(0, -count);
  return count && plainText(words.slice(-count).join(" ")) === plainText(known) && isStreet(rest.join(" ")) && !BEGINS_NAME.test(rest.at(-1)!) ? count : 0;
}

/**
 * A whole address in one line, taken apart: "1200 oak st #4 pasadena ca 91104". What nobody wrote is empty. Where it is not
 * clear what belongs to the street, everything does, but for the town that is `known` already.
 */
export function readAddress(typed: string, known = ""): TypedAddress {
  const withoutRegion = (value: string): string => (REGION.test(value) ? withoutRegion(value.replace(REGION, "")) : value);
  const line = withWholeNumber(typed.replace(/\s+/g, " ").trim());
  let rest = withoutRegion(line);
  const zip = /[\s,](\d{5})(?:-\d{4})?$/.exec(rest)?.[1] ?? "";
  if (zip) rest = withoutRegion(rest.replace(/[\s,]+\d{5}(?:-\d{4})?$/, ""));

  // Behind a street: "1 Space Park Dr #8" has its unit at the end.
  const named = [...rest.matchAll(UNIT)].find(({ index }) => isStreet(rest.slice(0, index)));
  const others = named ? `${rest.slice(0, named.index)},${rest.slice(named.index + named[0].length)}` : rest;
  const parts = others.split(",").map((part) => part.trim()).filter(Boolean);
  let street = parts.shift() ?? "";
  if (!isStreet(street)) return { city: "", street: line, unit: "", zip: "" };
  if (!parts.length) {
    const words = street.split(" ");
    const end = endOfStreet(words);
    const length = end < 0 ? words.length - wordsOfTown(words, known) : end + 1;
    const town = words.slice(length).join(" ");
    if (town && !isDirection(town)) {
      street = words.slice(0, length).join(" ");
      parts.push(town);
    }
  }
  const units = [...parts.filter((part) => ODD_UNIT.test(part)), ...(named ? [named[1]!] : [])];
  return { city: parts.filter((part) => !ODD_UNIT.test(part) && !beginsUnit(part)).join(", "), street, unit: units.map(unitText).join(", "), zip };
}

/** A line in the box for the street that says more than the street goes to the boxes it belongs to. What it leaves open stays. */
export function spreadAddress(now: TypedAddress): TypedAddress {
  const said = readAddress(now.street, now.city);
  return { city: said.city || now.city, street: said.street, unit: said.unit || now.unit, zip: said.zip || now.zip };
}

/** Where letters go by another town than the one people name first. */
const MAIL_TOWNS: Record<string, string> = {
  "90248": "Gardena", "90502": "Torrance", "90604": "Whittier", "90606": "Whittier", "91214": "La Crescenta", "91401": "Van Nuys", "91406": "Van Nuys",
  "91602": "North Hollywood", "91746": "La Puente", "93591": "Palmdale",
};

/**
 * The town in front of a ZIP code, as the post office and every listing write it. All of 90210 is "Beverly Hills", though
 * most of it lies in Los Angeles, and 91436 is "Encino". Only codes that begin with 900 are "Los Angeles", all but one.
 */
export function cityOf({ city, name: zip }: Pick<Area, "city" | "name">, areas: Pick<Area, "name" | "type">[]) {
  const names = namesIn(city);
  const own = names.find((town) => areas.some(({ name, type }) => type === "city" && name === town));
  return MAIL_TOWNS[zip] ?? own ?? (zip.startsWith("900") && zip !== "90094" ? null : names[0]) ?? "Los Angeles";
}

/** "1200 OAK STREET" or "1200 oak street", as somebody types it in a hurry: "1200 Oak St". Anything else stays as it is. */
export function tidyStreet(typed: string) {
  return shortStreet(capitalized(typed));
}

export function capitalized(typed: string) {
  const text = typed.replace(/\s+/g, " ").trim();
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

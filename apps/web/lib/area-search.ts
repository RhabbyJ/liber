import type { Area } from "./areas";

/**
 * Finds places by what people type. Only an exact name, ZIP code or known other name counts as an answer. Everything
 * looser (the start of a word, another order, abbreviations, typos) is a suggestion that a person has to choose.
 */
type MatchKind = "exact" | "prefix" | "word" | "fuzzy";
export type AreaHit = {
  area: Area;
  match: MatchKind;
  /** The name of a part of it, when that is what matched: "Valencia" for Santa Clarita. */
  part?: string;
};
type AreaSearch = {
  /** The places the text names exactly. One can be chosen for the person, several cannot. */
  exact: Area[];
  hits: AreaHit[];
  /** The text names a place that is not in Los Angeles County. */
  outside: boolean;
};

type Candidate = { compact: string; part?: string; text: string; tier: number; tokens: string[] };
type Entry = { area: Area; candidates: Candidate[]; name: string };

/** Lower is closer. The town a place lies in, and what is loose, only help to find it and never name it. */
const [NAME, OTHER_NAME, PART, TOWN, LOOSE] = [1, 2, 3, 4, Infinity];
const MOST_HITS = 8;
const MOST_OWN = 4;
const STATE = ["ca", "calif", "california", "us", "usa", "united states"];
const SHORT_FORMS: Record<string, string> = {
  e: "east", ft: "fort", hts: "heights", mt: "mount", mtn: "mountain", n: "north", ne: "northeast", nw: "northwest",
  pk: "park", s: "south", se: "southeast", st: "saint", sw: "southwest", w: "west",
};
const TYPE_RANK = { city: 0, region: 1, neighborhood: 2, zip: 3 } as const;

/** Places people may try although LiberDoor does not cover them, so that they hear why and get no guess instead. */
const ELSEWHERE = `
  anaheim,irvine,santa ana,huntington beach,newport beach,costa mesa,fullerton,garden grove,orange,laguna beach,laguna niguel,laguna hills,mission viejo,lake forest,
  tustin,yorba linda,brea,buena park,cypress,seal beach,la palma,placentia,san clemente,san juan capistrano,dana point,aliso viejo,fountain valley,westminster,
  los alamitos,ventura,oxnard,camarillo,thousand oaks,simi valley,moorpark,newbury park,ojai,santa paula,riverside,san bernardino,ontario,rancho cucamonga,fontana,upland,
  chino,chino hills,corona,redlands,rialto,eastvale,moreno valley,murrieta,temecula,menifee,hemet,palm springs,palm desert,joshua tree,victorville,hesperia,big bear,
  lake arrowhead,san diego,carlsbad,oceanside,escondido,chula vista,la jolla,santa barbara,montecito,goleta,san luis obispo,bakersfield,kern,fresno,san francisco,
  san jose,oakland,berkeley,palo alto,sacramento,monterey county,napa,lake tahoe,las vegas,henderson,reno,phoenix,scottsdale,tucson,seattle,portland,salt lake city,denver,
  dallas,houston,austin,chicago,miami,atlanta,boston,new york,brooklyn`.trim().split(/,\s*/);

/** Lower case, without accents and punctuation: "La Cañada" is "la canada". */
export function plainText(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Entries of one's own, such as homes. Every typed word begins one of their words, in any order, and at least one of them
 * begins a word of the title: whoever types only the town means the town, and not the homes they have there.
 */
export function ownHits<Own extends { search: string; title: string }>(own: Own[], text: string) {
  const typed = plainText(text).split(" ").filter(Boolean);
  const begins = (words: string) => (word: string) => plainText(words).split(" ").some((one) => one.startsWith(word));
  return own.filter(({ search, title }) => typed.every(begins(search)) && typed.some(begins(title))).slice(0, MOST_OWN);
}

/** What is in a ZIP code, one by one: "Echo Park and Silver Lake". */
export const namesIn = (city: string | null) => city?.split(/, | and /) ?? [];

export function createAreaIndex(areas: Area[]) {
  const entries = areas.map(entryOf);
  const zips = new Set(entries.flatMap(({ area, name }) => (area.type === "zip" ? [name] : [])));
  return (text: string, most = MOST_HITS) => search(entries, zips, text, most);
}

function entryOf(area: Area): Entry {
  const name = plainText(area.name);
  const candidates = new Map<string, Candidate>();
  const add = (written: string, tier: number) => {
    const text = plainText(written);
    if (text && !candidates.has(text)) candidates.set(text, { compact: text.replaceAll(" ", ""), ...(tier === PART ? { part: titled(written) } : {}), text, tier, tokens: tokensOf(text) });
  };
  add(name, NAME);
  // "valley" is short for the San Fernando Valley, and "northeast la" is another name of Eastside LA.
  for (const term of area.terms) add(term, ` ${name} `.includes(` ${term} `) ? NAME : OTHER_NAME);
  for (const part of area.parts ?? []) add(part, PART);
  add(area.slug, LOOSE);
  if (area.type === "neighborhood" && area.city) add(`${area.name} ${area.city}`, TOWN);
  if (area.type === "zip") for (const town of namesIn(area.city)) add(town, TOWN);
  return { area, candidates: [...candidates.values()], name };
}

function search(entries: Entry[], zips: ReadonlySet<string>, text: string, most: number): AreaSearch {
  const query = plainText(text).replace(/^city of (?=.)/, "");
  if (!query) return { exact: [], hits: [], outside: false };

  // The only number in a text is a ZIP code: "Pasadena, CA 91104-1234". With another number it is a street address.
  const zip = /^\D*(\d{5})(?: \d{4})?\D*$/.exec(query)?.[1];
  const plain = withoutState(query);
  const queries = zip && zips.has(zip) ? [zip] : [...new Set([query, plain, plain.replace(/^the (?=.)/, "")])];
  // What stands before a ZIP code, also while that is still being typed.
  const before = withoutState(/^(\D+) \d{1,5}(?: \d{1,4})?$/.exec(plain)?.[1] ?? "");
  const loose = [...new Set([...queries, before].filter(Boolean))];
  const digits = /^\d+$/.test(queries[0]!);

  type Scored = { candidate: Candidate; entry: Entry; match: MatchKind; score: number };
  let scored = entries.flatMap((entry): Scored[] => {
    const same = entry.candidates.find(({ text: name, tier }) => tier <= PART && queries.includes(name));
    if (same) return [{ candidate: same, entry, match: "exact", score: 1000 - 10 * same.tier }];
    const found = looseScore(entry, loose);
    // "la ca" may be Los Angeles, CA. Until more is typed it is also the start of La Cañada.
    const isStart = query !== plain && entry.candidates.some(({ text: name, tier }) => tier <= OTHER_NAME && name.startsWith(query));
    return found ? [{ ...found, entry, score: found.score + (isStart ? 50 : 0) }] : [];
  });
  // Typo help is a last resort: once anything matches as typed, near misses are noise.
  if (scored.some(({ match }) => match !== "fuzzy")) scored = scored.filter(({ match }) => match !== "fuzzy");
  else if (zip ? /^9[0-6]/.test(zip) : isElsewhere(plain)) return { exact: [], hits: [], outside: true };

  // Digits mean a ZIP code, so those come before places that carry one as another name.
  const rank = ({ area }: Entry) => (digits && area.type === "zip" ? -1 : TYPE_RANK[area.type]);
  scored.sort((a, b) => b.score - a.score || rank(a.entry) - rank(b.entry) || a.entry.name.length - b.entry.name.length || (a.entry.area.slug < b.entry.area.slug ? -1 : 1));
  const closest = Math.min(...scored.map(({ candidate, match }) => (match === "exact" ? candidate.tier : LOOSE)));
  return {
    exact: scored.filter(({ candidate, match }) => match === "exact" && candidate.tier === closest).map(({ entry }) => entry.area),
    hits: scored.slice(0, most).map(({ candidate: { part }, entry, match }) => ({ area: entry.area, match, ...(part ? { part } : {}) })),
    outside: false,
  };
}

/**
 * What somebody means who has not typed all of it. A word in the name of a region counts more than the start of a small
 * place: "valley" is the San Gabriel Valley rather than Valley Glen. The start of a name counts more than that of another
 * name: "north" is Northridge rather than Eastside LA, also known as Northeast LA. A part of a place, or a town that it
 * only lies in, comes last: "hollywood" is West Hollywood rather than 90028.
 */
function weigh({ area: { type } }: Entry, { tier }: Candidate, { match, score }: { match: MatchKind; score: number }) {
  if (tier > OTHER_NAME) return score - 250;
  if (match === "word") return type === "region" && tier === NAME ? 850 : score;
  return match === "prefix" ? score - (type === "neighborhood" ? 100 : 0) - (tier === OTHER_NAME ? 110 : 0) : score;
}

function looseScore(entry: Entry, queries: string[]) {
  let best: { candidate: Candidate; match: MatchKind; score: number } | null = null;
  for (const query of queries) {
    const tokens = tokensOf(query);
    const compact = query.replaceAll(" ", "");
    for (const candidate of entry.candidates) {
      const result = scoreOf(query, tokens, compact, candidate);
      const score = result ? weigh(entry, candidate, result) : 0;
      if (result && (!best || score > best.score)) best = { candidate, match: result.match, score };
    }
  }
  return best;
}

function scoreOf(query: string, tokens: string[], compact: string, candidate: Candidate): { match: MatchKind; score: number } | null {
  if (candidate.text.startsWith(query)) return { match: "prefix", score: 900 };
  if (compact.length >= 3 && candidate.compact.startsWith(compact)) return { match: "prefix", score: 880 };
  if (/^\d+$/.test(query)) return null;

  const found = matchTokens(tokens, candidate.tokens);
  if (found && found.edits === 0) return found.anchored ? { match: "prefix", score: 860 } : { match: "word", score: 700 };
  if (found && query.length >= 4) return { match: "fuzzy", score: 500 - found.edits * 60 + (found.anchored ? 20 : 0) };
  if (compact.length >= 5) {
    const most = allowedEdits(compact);
    const distance = Math.min(...[1, 0].map((extra) => editDistance(compact, candidate.compact.slice(0, compact.length + extra), most)));
    if (distance <= most) return { match: "fuzzy", score: 440 - distance * 60 };
  }
  return null;
}

/**
 * Match every query token to a distinct candidate token. The final query token
 * may be a partial word that is still being typed. Returns total typo edits and
 * whether the first query token matched the first candidate word.
 */
function matchTokens(queryTokens: string[], candidateTokens: string[]) {
  if (queryTokens.length === 0 || queryTokens.length > candidateTokens.length) return null;
  const used = new Set<number>();
  let edits = 0;
  let anchored = false;
  for (let index = 0; index < queryTokens.length; index += 1) {
    const token = queryTokens[index];
    const isLast = index === queryTokens.length - 1;
    let bestPosition = -1;
    let bestEdits = Infinity;
    for (let position = 0; position < candidateTokens.length; position += 1) {
      if (used.has(position)) continue;
      const tokenEdits = tokenDistance(token, candidateTokens[position], isLast);
      if (tokenEdits < bestEdits || (tokenEdits === bestEdits && position === index)) {
        bestEdits = tokenEdits;
        bestPosition = position;
      }
      if (bestEdits === 0 && bestPosition === index) break;
    }
    if (bestPosition < 0 || !Number.isFinite(bestEdits)) return null;
    used.add(bestPosition);
    edits += bestEdits;
    if (index === 0) anchored = bestPosition === 0;
  }
  return { anchored, edits };
}

function tokenDistance(queryToken: string, candidateToken: string, allowPrefix: boolean) {
  if (candidateToken === queryToken) return 0;
  if (allowPrefix && candidateToken.startsWith(queryToken)) return 0;
  const budget = allowedEdits(queryToken);
  if (budget === 0) return Infinity;
  const whole = editDistance(queryToken, candidateToken, budget);
  if (!allowPrefix) return whole <= budget ? whole : Infinity;
  const prefix = Math.min(
    editDistance(queryToken, candidateToken.slice(0, queryToken.length), budget),
    editDistance(queryToken, candidateToken.slice(0, queryToken.length + 1), budget),
  );
  const distance = Math.min(whole, prefix);
  return distance <= budget ? distance : Infinity;
}

function allowedEdits(token: string) {
  if (/^\d+$/.test(token) || token.length < 4) return 0;
  return token.length < 8 ? 1 : 2;
}

/** Optimal-string-alignment distance with an early exit once the budget is exceeded. */
function editDistance(left: string, right: string, budget: number) {
  if (Math.abs(left.length - right.length) > budget) return budget + 1;
  let previousPrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let rowMinimum = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      let value = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
      if (row > 1 && column > 1 && left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1]) {
        value = Math.min(value, previousPrevious[column - 2] + 1);
      }
      current[column] = value;
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > budget) return budget + 1;
    previousPrevious = previous;
    previous = current;
  }
  return previous[right.length];
}

function tokensOf(text: string) {
  return text.split(" ").filter(Boolean).map((token) => SHORT_FORMS[token] ?? token);
}

function withoutState(query: string) {
  let value = query;
  for (;;) {
    const match = STATE.find((token) => value.endsWith(` ${token}`));
    if (!match) return value;
    value = value.slice(0, -(match.length + 1)).trim();
  }
}

/** From the fourth letter on: "anah" is on its way to Anaheim. */
function isElsewhere(query: string) {
  const name = query.replace(/ (?:az|co|fl|ga|il|ma|nv|ny|or|tx|ut|wa)$/, "");
  return name.length >= 4 && ELSEWHERE.some((place) => `${place} county`.startsWith(name));
}

/** "belmont shore" as a name. One that was written with capitals stays as it is. */
const titled = (name: string) => (/[A-Z]/.test(name) ? name : name.replace(/(^|[\s-])[a-z]/g, (start) => start.toUpperCase()));

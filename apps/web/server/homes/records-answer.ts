import { describes, LIMITS, SMALLEST_HOME, SQFT_PER_ACRE, type HomeType } from "@liber/validators";

/** What public records say about a home. Only what they really say: everything else is missing. */
export type HomeRecord = {
  facts: Partial<Record<"bathrooms" | "bedrooms" | "lotSize" | "parkingSpaces" | "squareFeet" | "stories" | "yearBuilt", number>>;
  id: string;
  /** Whom the county has as the owner, in its own words: "RIVERA MAYA & JOSE". Only for the admin who checks the home. */
  owner: string | null;
  /** The address the record is of, as they write it. They answer a question they half understand with a neighbor. */
  place: { street: string; zip: string } | null;
};

/** The parts of a record that are asked for, by Melissa's names. */
export const COLUMNS = "GrpParcel,GrpPrimaryOwner,GrpPropertyAddress,GrpPropertyUseInfo,GrpPropertySize,GrpIntRoomInfo,GrpParking";

/** Why the question itself was refused: a wrong key, no credits left, a fault on their side. It comes with the number of a good answer. */
export const refusedWith = (body: unknown) => /\b[GS]E\d\d\b/.exec(String(isFields(body) ? body.TransmissionResults ?? "" : ""))?.[0] ?? null;

/** One answer as facts. Null for an address the records do not know, or know more than once. */
export function recordOf(body: unknown, type: HomeType): HomeRecord | null {
  const [home] = isFields(body) && Array.isArray(body.Records) ? body.Records as unknown[] : [];
  if (!isFields(home)) return null;
  const codes = String(home.Results ?? "").split(",").map((code) => code.trim());
  // YS01, 02, 06 and 07 found exactly this parcel or address. YS05 found several.
  if (!codes.some((code) => ["YS01", "YS02", "YS06", "YS07"].includes(code)) || codes.includes("YS05")) return null;
  const [owner, parcel, parking, rooms, size] = [part(home, "PrimaryOwner"), part(home, "Parcel"), part(home, "Parking"), part(home, "IntRoomInfo"), part(home, "PropertySize")];
  const id = [parcel.FIPSCode, parcel.UnformattedAPN ?? parcel.FormattedAPN].map((one) => String(one ?? "").trim());
  if (!id.every(Boolean)) return null;

  const within = (value: unknown, max: number, { min = 1, step = 1 } = {}) => {
    const number = Math.round(Number(value) / step) * step;
    return value !== null && value !== "" && number >= min && number <= max ? number : undefined;
  };
  const has = describes(type);
  const facts: { [Fact in keyof HomeRecord["facts"]]: number | undefined } = {
    ...(has.rooms ? {
      // Their number counts a half bath as a whole one.
      bathrooms: within(Number(rooms.BathCount) - (Number(rooms.BathPartialCount) || 0) / 2, LIMITS.baths, { min: 0.5, step: 0.5 }),
      bedrooms: within(rooms.BedroomsCount, LIMITS.beds),
      parkingSpaces: within(parking.ParkingSpaceCount, LIMITS.parking),
      squareFeet: within(size.AreaBuilding, LIMITS.feet, { min: SMALLEST_HOME }),
      // Besides numbers they write "2+B" or "S/L": those are left to the seller.
      stories: /^\d+$/.test(String(rooms.StoriesCount ?? "")) ? within(rooms.StoriesCount, LIMITS.stories) : undefined,
      yearBuilt: within(part(home, "PropertyUseInfo").YearBuilt, new Date().getFullYear(), { min: LIMITS.year.min }),
    } : {}),
    lotSize: has.lot ? within(size.AreaLotSF, LIMITS.lot) ?? within(Number(size.AreaLotAcres) * SQFT_PER_ACRE, LIMITS.lot) : undefined,
  };
  const names = [owner.Name1Full, owner.Name2Full].map((name) => String(name ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const at = part(home, "PropertyAddress");
  const [street, zip] = [at.Address, at.Zip].map((one) => String(one ?? "").trim());
  return {
    facts: Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined)), id: id.join("-"), owner: names.join(" & ").slice(0, 300) || null,
    place: street && /^\d{5}/.test(zip!) ? { street, zip: zip!.slice(0, 5) } : null,
  };
}

/**
 * Whether these words, the county's or those on an ID, can be this account: every word of the name is in them. "Bob" for "Robert" is for
 * a person to see. Some people have one name only, or a last name of one letter: then both have to say exactly the same.
 */
export function isNamed(owner: string, name: string) {
  const [there, here] = [owner, name].map((text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) as [string[], string[]];
  if (here.length && [...here].sort().join(" ") === [...there].sort().join(" ")) return true;
  const words = here.filter((word) => word.length > 1);
  return words.length > 1 && words.every((word) => there.includes(word));
}

/** Words that say how somebody owns, not who they are. */
const ABOUT_OWNING = new Set("and as co etal et al family jr living of revocable sr the tr trs trust trustee trustees ii iii iv".split(" "));
/** Somebody who carries the name of a company need not be the one who decides for it. */
const COMPANY = /\b(assn|association|assoc|bank|builders|capital|church|city|co|company|construction|corp|corporation|county|developers|development|district|enterprises?|foundation|fund|group|holdings?|homes|inc|industries|investments?|investors|l ?l ?c|l ?l ?p|l ?p|ltd|management|ministries|partners|partnership|properties|property|real estate|realty|rentals|services|solutions|state|university|ventures)\b/;
/** Whoever carries the name of somebody who has died need not be the heir. */
const LEFT_BEHIND = /\b(dec|decd|deceased|est|estate|heirs?)\b/;
const wordsOf = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter((word) => word && !ABOUT_OWNING.has(word));

/** "RIVERA, L.L.C." as "rivera l l c". */
const plainly = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");

/** "JR", "III": which one of a family. */
const generationOf = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter((word) => ["jr", "sr", "ii", "iii", "iv"].includes(word)).join();

/**
 * Whether the county's owner is the person on this ID, surely enough that nobody has to look: the first and the last name both
 * stand in one of the owners, and no other name speaks against it ("GARCIA JOSE M" is not Jose Luis Garcia). Spouses can share a
 * last name: "RIVERA JOSE & MAYA". A father and a son can share all of it and the address too, so "SR" on only one of the two is
 * a doubt. Everything else, every company too, is for a person to see.
 */
export function isOwnerOnRecord(owner: string, nameOnId: string) {
  const id = wordsOf(nameOnId);
  const [first, last] = [id[0], id.at(-1)];
  if (!first || !last || first === last || first.length < 2 || last.length < 2 || [COMPANY, LEFT_BEHIND].some((words) => words.test(plainly(owner)))) return false;
  const people = owner.split(/&|;|\band\b/i).map((text) => ({ generation: generationOf(text), words: wordsOf(text) })).filter(({ words }) => words.length);
  return people.some(({ generation, words }, index) => {
    const shared = words.length === 1 && index > 0 && people[0]!.words.includes(last) ? [...words, last] : words;
    if (!shared.includes(first) || !shared.includes(last) || generation !== generationOf(nameOnId)) return false;
    const [others, mine] = [shared.filter((word) => !id.includes(word)), id.filter((word) => !shared.includes(word))];
    return !others.length || !mine.length || others.every((word) => mine.some((one) => one.startsWith(word) || word.startsWith(one)));
  });
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const part = (fields: Fields, name: string): Fields => (isFields(fields[name]) ? fields[name] : {});

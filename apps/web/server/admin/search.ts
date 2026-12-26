import { Prisma } from "@liber/db";

/** The code other people see beside a name, worked out the way publicIdentityCode() does. */
const code = Prisma.sql`upper(left(encode(sha256(convert_to('liber:public-identity:' || account.id::text, 'UTF8')), 'hex'), 12))`;

/** What nobody types the way it is written: accents, and an apostrophe of which there are five kinds. */
const LEFT_OUT = "[\\u0300-\\u036f'’‘ʼ`´]";
const BETWEEN = "[\\s.,()/#-]+";
const plain = (text: string) => text.normalize("NFD").replace(new RegExp(LEFT_OUT, "g"), "").toLowerCase();
const plainSql = (text: Prisma.Sql) => Prisma.sql`lower(regexp_replace(normalize(${text}, NFD), ${LEFT_OUT}, '', 'g'))`;
const email = plainSql(Prisma.sql`account.email`);
/** Every word of the name and the address with a space before it. */
const words = Prisma.sql`' ' || regexp_replace(${plainSql(Prisma.sql`concat_ws(' ', account.name, account.email)`)}, ${BETWEEN}, ' ', 'g')`;
const home = Prisma.sql`' ' || regexp_replace(${plainSql(Prisma.sql`concat_ws(' ', home."addressLine1", home."addressLine2", home.city, home.zip)`)}, ${BETWEEN}, ' ', 'g')`;
const like = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/**
 * Whom an admin means, as a condition on public."User" account: every word has to begin a word of the name, or be part of
 * the address or of the code others see. So "Dora D.", "dunn dora" and "D4DB 7DEC 9F84" all find Dora Dunn. So does the
 * address of one of Dora's homes.
 */
export function meantBy(text: string) {
  const parts = plain(text).split(/\s+/).flatMap((word) => (word.includes("@") ? word : word.split(new RegExp(BETWEEN)))).filter(Boolean);
  if (!parts.length) return Prisma.sql`true`;
  const person = Prisma.join(parts.map((part) => Prisma.sql`(${Prisma.join([
    Prisma.sql`${words} LIKE ${`% ${like(part)}%`}`,
    // Two letters are part of nearly every address.
    ...(part.length > 2 ? [Prisma.sql`${email} LIKE ${`%${like(part)}%`}`] : []),
    ...(/^[0-9a-f]{4,12}$/.test(part) ? [Prisma.sql`${code} LIKE ${`%${part.toUpperCase()}%`}`] : []),
  ], " OR ")})`), " AND ");
  return Prisma.sql`((${person}) OR EXISTS (SELECT 1 FROM public."SellerProperty" home WHERE home."ownerUserId" = account.id
    AND ${Prisma.join(parts.map((part) => Prisma.sql`${home} LIKE ${`% ${like(part)}%`}`), " AND ")}))`;
}

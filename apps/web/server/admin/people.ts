import { prisma, Prisma } from "@liber/db";
import { PEOPLE_PER_PAGE, type PeopleQuery } from "../../lib/admin-people";
import { listOf } from "../../lib/format";
import { testingMode } from "../testing-mode";
import { accountPerson, type AccountPerson } from "./names";
import { meantBy } from "./search";
import { roleFromTesting } from "./test-admins";

type PersonState = { label: string; tone: "bad" | "wait" };
type PersonRow = { email: string; joinedAt: string; lastActiveAt: string | null; person: AccountPerson; roles: string; state: PersonState | null };

type Row = {
  access: string | null; avatarVariant: string; createdAt: Date; email: string; hidden: boolean; id: string; lastActiveAt: Date | null; name: string | null;
  roles: string[]; status: string; testing: boolean;
};

/** What about an account an admin should notice first. Nothing for an ordinary one. */
function personState({ access, hidden, suspended, testing }: { access: string | null; hidden: boolean; suspended: boolean; testing: boolean }): PersonState | null {
  if (suspended) return { label: "Suspended", tone: "bad" };
  if (testing) return { label: "Admin from testing", tone: "bad" };
  if (access === "PENDING") return { label: "Waiting for approval", tone: "wait" };
  if (access === "SUSPENDED") return { label: "Seller access on hold", tone: "bad" };
  return hidden ? { label: "Profile hidden", tone: "wait" } : null;
}

/** "Buyer and seller", "Admin", "No role yet" */
export function rolesText(roles: string[]) {
  const names = ["BUYER", "SELLER", "ADMIN"].filter((role) => roles.includes(role)).map((role, index) => (index ? role.toLowerCase() : `${role[0]}${role.slice(1).toLowerCase()}`));
  return names.length ? listOf(names) : "No role yet";
}

const STATES: Record<string, Prisma.Sql> = {
  held: Prisma.sql`access.status = 'SUSPENDED'`, hidden: Prisma.sql`profile."hiddenAt" IS NOT NULL`,
  suspended: Prisma.sql`account.status = 'SUSPENDED'`, waiting: Prisma.sql`access.status = 'PENDING' AND 'SELLER' = ANY (account.roles)`,
};

/** Newest first. */
export async function people({ page, q, role, state }: PeopleQuery): Promise<{ rows: PersonRow[]; total: number }> {
  const found = Prisma.join([
    meantBy(q),
    role ? Prisma.sql`${role.toUpperCase()} = ANY (account.roles::text[])` : Prisma.sql`true`,
    STATES[state] ?? Prisma.sql`true`,
  ], " AND ");
  const from = Prisma.sql`FROM public."User" account LEFT JOIN public."SellerAccess" access ON access."userId" = account.id
    LEFT JOIN public."BuyerProfile" profile ON profile."userId" = account.id WHERE ${found}`;
  const [rows, [{ total }]] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT account.id::text AS id, account.email, account.name, account."avatarVariant", account."createdAt", account."lastActiveAt", account.roles::text[] AS roles, account.status::text AS status,
        CASE WHEN 'SELLER' = ANY (account.roles) THEN access.status::text END AS access, profile."hiddenAt" IS NOT NULL AS hidden,
        CASE WHEN 'ADMIN' = ANY (account.roles) AND NOT ${testingMode()} THEN ${roleFromTesting(Prisma.sql`account.id`)} ELSE false END AS testing
      ${from} ORDER BY account."createdAt" DESC, account.id DESC LIMIT ${PEOPLE_PER_PAGE} OFFSET ${(page - 1) * PEOPLE_PER_PAGE}`,
    prisma.$queryRaw<[{ total: number }]>`SELECT count(*)::integer AS total ${from}`,
  ]);
  return {
    rows: rows.map(({ access, createdAt, email, hidden, lastActiveAt, roles, status, testing, ...account }) => ({
      email, joinedAt: createdAt.toISOString(), lastActiveAt: lastActiveAt?.toISOString() ?? null, person: accountPerson({ ...account, email }), roles: rolesText(roles),
      state: personState({ access, hidden, suspended: status === "SUSPENDED", testing }),
    })),
    total,
  };
}

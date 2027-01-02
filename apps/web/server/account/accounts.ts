import { prisma, Prisma } from "@liber/db";
import type { SignupRole } from "@liber/validators/src/account";
import { randomUUID } from "node:crypto";
import type { AppRole } from "../authz";
import { TERMS_VERSION } from "../../lib/terms";
import { mailPauseLeft } from "./limits";
import { sign } from "./sealed";

/** A sign-in address as Supabase knows it, beside the person LiberDoor knows. Never leaves the server. */
export type Account = {
  confirmed: boolean;
  email: string;
  id: string;
  /** Nobody has been inside yet. */
  isNew: boolean;
  /** Changes with the password, see passwordMark(). */
  mark: string;
  /** Null when LiberDoor has no person for this address, or another one: nobody gets in until somebody has looked at it. */
  person: { name: string; roles: AppRole[]; status: "ACTIVE" | "SUSPENDED"; suspendedReason: string | null } | null;
  /** When the last sign-up code went out. It works for an hour. */
  signupCodeAt: Date | null;
};

type Row = {
  confirmed: boolean; email: string; id: string; isNew: boolean; name: string | null; passwordHash: string | null; personId: string | null;
  roles: AppRole[] | null; signupCodeAt: Date | null; status: "ACTIVE" | "SUSPENDED" | null; suspendedReason: string | null;
};

const SELECT = Prisma.sql`
  SELECT account.id::text, account.email, account.email_confirmed_at IS NOT NULL AS confirmed, account.encrypted_password AS "passwordHash",
    account.confirmation_sent_at AS "signupCodeAt", person."lastActiveAt" IS NULL AS "isNew",
    person.id::text AS "personId", person.name, person.roles::text[] AS roles, person.status::text AS status, person."suspendedReason"
  FROM auth.users account
  LEFT JOIN public."User" person ON person.id = account.id AND lower(btrim(person.email)) = account.email`;

export const accountByEmail = async (email: string) => read(await prisma.$queryRaw<Row[]>`${SELECT} WHERE account.email = ${email} AND NOT account.is_sso_user`);
export const accountById = async (id: string) => read(await prisma.$queryRaw<Row[]>`${SELECT} WHERE account.id = ${id}::uuid`);

function read([row]: Row[]): Account | null {
  if (!row) return null;
  const { confirmed, email, id, isNew, name, passwordHash, personId, roles, signupCodeAt, status, suspendedReason } = row;
  return {
    confirmed, email, id, isNew, mark: passwordMark(passwordHash ?? id), signupCodeAt,
    person: personId ? { name: name ?? "", roles: roles ?? [], status: status ?? "SUSPENDED", suspendedReason } : null,
  };
}

/** Their last code is less than a minute old. Another mail would only make it useless before it is read. */
export const isCodeOnItsWay = ({ signupCodeAt }: Account) => mailPauseLeft(signupCodeAt?.getTime() ?? 0) > 0;

/**
 * Tells whether an account still has the password that was typed in this browser, without keeping the password or its
 * hash anywhere: anybody can sign up again with an address that is not confirmed yet, and then it has theirs.
 */
export const passwordMark = (passwordHash: string) => sign("password", passwordHash);
/** For a browser whose password no account has. It looks like the others and fits none. */
export const noMark = () => passwordMark(randomUUID());

/** An older account under another sign-in identity uses this address. Supabase then refuses it with a plain fault. */
export async function isHeldByAnother(email: string) {
  const [row] = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM public."User" person WHERE lower(btrim(person.email)) = ${email}
      AND NOT EXISTS (SELECT 1 FROM auth.users account WHERE account.id = person.id AND account.email = ${email})`;
  return row !== undefined;
}

/**
 * The mark of the password that was typed here, when the account has it. Both are read at once: somebody else can sign up with
 * the same address at any moment, and the mark of their password must never get into this browser. Counted like logging in,
 * because it can be used for guessing.
 */
export async function markOf(id: string, password: string) {
  const [row] = await prisma.$queryRaw<{ fits: boolean | null; passwordHash: string }[]>`
    SELECT encrypted_password AS "passwordHash", encrypted_password = extensions.crypt(${password}, encrypted_password) AS fits FROM auth.users
    WHERE id = ${id}::uuid AND encrypted_password LIKE '$2%'`;
  return row?.fits ? passwordMark(row.passwordHash) : null;
}

/**
 * For what Supabase does not say: whether somebody whom it refuses for another reason knew the password, and whether an
 * account has this password already.
 */
export const isPasswordOf = async (id: string, password: string) => await markOf(id, password) !== null;

const ROLES = { both: ["BUYER", "SELLER"], buyer: ["BUYER"], seller: ["SELLER"] } as const satisfies Record<SignupRole, AppRole[]>;

/** The answer somebody gave when they signed up, read back from their roles. */
export function signupRole(roles: AppRole[]): SignupRole | undefined {
  return (["both", "buyer", "seller"] as const).find((role) => [...ROLES[role]].sort().join() === [...roles].sort().join());
}

/**
 * Writes what somebody said about themselves when they signed up. An account takes it only until somebody has been
 * inside, or while it has no role. After that its name may stand on papers that were checked, and no way in may change it.
 * Every form that leads here says that they agree to the terms.
 */
export async function introduce(id: string, { name, role }: { name: string; role: SignupRole }) {
  await prisma.$executeRaw`
    UPDATE public."User" SET name = ${name}, roles = ${[...ROLES[role]]}::text[]::public."UserRole"[],
      "termsVersion" = ${TERMS_VERSION}, "termsAcceptedAt" = now() AT TIME ZONE 'utc', "updatedAt" = now() AT TIME ZONE 'utc'
    WHERE id = ${id}::uuid AND status = 'ACTIVE' AND (cardinality(roles) = 0 OR "lastActiveAt" IS NULL)`;
}

/**
 * Takes back what somebody typed who signed up and never proved that the address is theirs: the password, the name, the
 * roles. It goes before somebody else proves it, so a stranger's password never opens what they confirm. Not through
 * Supabase, where a new password would end the code that is about to be used. An account that was ever in use stays.
 */
export async function undoSignUp(id: string) {
  await prisma.$executeRaw`
    WITH unused AS (
      UPDATE public."User" SET name = '', roles = '{}', "termsVersion" = NULL, "termsAcceptedAt" = NULL, "updatedAt" = now() AT TIME ZONE 'utc' WHERE id = ${id}::uuid AND "lastActiveAt" IS NULL RETURNING id
    )
    UPDATE auth.users account SET encrypted_password = NULL FROM unused WHERE account.id = unused.id`;
}

/** Nobody has the password any more and everybody is logged out. "Forgot password?" is the way back for whoever reads the mail. */
export async function lockOut(id: string) {
  await prisma.$executeRaw`
    WITH account AS (UPDATE auth.users SET encrypted_password = NULL WHERE id = ${id}::uuid RETURNING id)
    DELETE FROM auth.sessions session USING account WHERE session.user_id = account.id`;
}

/** Asks for access as a seller once. Whoever asked before keeps the answer they got. */
export async function askForSellerAccess(userId: string, client: Pick<typeof prisma, "sellerAccess"> = prisma) {
  await client.sellerAccess.upsert({ create: { status: "PENDING", userId }, select: { id: true }, update: {}, where: { userId } });
}

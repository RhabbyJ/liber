import { prisma } from "@liber/db";
import { notFound, redirect } from "next/navigation";
import { after, connection } from "next/server";
import { cache } from "react";
import { logInAgainFor } from "../lib/login-link";
import { TERMS_VERSION } from "../lib/terms";
import { secondStepFor } from "./account/second-step";
import { isAuthOutage } from "./auth-client";
import { defaultPathForSessionUser, pathForSignedInAuthIntent } from "./auth-intent";
import { hasRole, type AppRole, type SellerStatus, type SessionUser } from "./authz";
import { unavailable } from "./core/errors";
import { sessionAuth } from "./supabase";
import { grantTestAccess, lacksTestAccess } from "./test-access";
import { testingMode } from "./testing-mode";

export { defaultPathForSessionUser, pathForSignedInAuthIntent };

const SEEN_EVERY_MS = 60 * 60_000;

type Person = {
  /** This login has shown the code from a phone that still counts. */
  adminCode: boolean;
  avatarVariant: string | null;
  buyerProfileHidden: boolean | null;
  buyerProfileId: string | null;
  buyerProfileStatus: "ACTIVE" | "DRAFT" | "PAUSED" | null;
  email: string;
  hasAdminCode: boolean;
  lastActiveAt: Date | null;
  name: string | null;
  roles: AppRole[];
  sellerStatus: SellerStatus | null;
  termsVersion: string | null;
};

/**
 * Who is asking, or null when nobody is signed in. The token is checked here without a network call; the database
 * then says whether that session still exists (signing out ends it everywhere at once) and what the person may do.
 * While Supabase or the database cannot be reached this throws UNAVAILABLE: an outage must not look like being signed out.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  await connection();
  const session = await verifiedSession();
  if (!session) return null;

  let person: Person | undefined;
  try {
    person = await readPerson(session);
    if (person && testingMode() && lacksTestAccess(person)) {
      await grantTestAccess(session.userId);
      person = await readPerson(session);
    }
  } catch (error) {
    throw unavailable(error);
  }
  if (!person) return null;

  if (!person.lastActiveAt || Date.now() - person.lastActiveAt.getTime() > SEEN_EVERY_MS) {
    after(() => prisma.user.update({ data: { lastActiveAt: new Date() }, select: { id: true }, where: { id: session.userId } }).catch(() => {}));
  }
  // Everybody is an admin while testing mode is on, and nobody would set up their phone for that.
  const isLocked = person.roles.includes("ADMIN") && !person.adminCode && !testingMode();
  return {
    ...(person.termsVersion !== TERMS_VERSION && { hasOldTerms: true as const }),
    ...(isLocked && { adminStep: person.hasAdminCode ? "ENTER" : "SET_UP" }),
    avatarVariant: person.avatarVariant,
    buyerProfile: person.buyerProfileId && person.buyerProfileStatus
      ? { hidden: person.buyerProfileHidden === true, id: person.buyerProfileId, status: person.buyerProfileStatus }
      : null,
    email: person.email,
    id: session.userId,
    name: person.name,
    roles: isLocked ? person.roles.filter((one) => one !== "ADMIN") : person.roles,
    sellerStatus: person.sellerStatus,
  };
});

/** For pages: anyone signed in, or the login page and then back to `next`. */
export async function requireUser(next: string) {
  const user = await getSessionUser();
  if (!user) redirect(logInAgainFor(next));
  return user;
}

/** For pages of one role. For anybody else there is nothing here, and app/not-found.tsx says whom the page is for. */
export async function requireSessionRole(role: AppRole, next = "") {
  const user = await getSessionUser();
  if (!user) redirect(logInAgainFor(next));
  if (!hasRole(user, role)) {
    if (user.adminStep && (role === "ADMIN" || !user.roles.length)) redirect(secondStepFor(next));
    // Somebody new has one question left to answer first.
    if (!user.roles.length) redirect("/account");
    notFound();
  }
  return user;
}

async function verifiedSession() {
  const auth = await sessionAuth();
  if (!auth) return null;
  const { data, error } = await auth.getClaims();
  if (error && isAuthOutage(error)) throw unavailable(error);
  const { session_id: sessionId, sub: userId } = data?.claims ?? {};
  return !error && sessionId && userId ? { sessionId, userId } : null;
}

async function readPerson({ sessionId, userId }: { sessionId: string; userId: string }) {
  const [person] = await prisma.$queryRaw<Person[]>`
    SELECT person.email, person.name, person."avatarVariant", person.roles::text[] AS roles, person."lastActiveAt",
      coalesce(session.aal::text, 'aal1') = 'aal2' AND phone.works AS "adminCode", phone.works AS "hasAdminCode",
      person."termsVersion", access.status::text AS "sellerStatus",
      profile.id AS "buyerProfileId", profile.status::text AS "buyerProfileStatus", profile."hiddenAt" IS NOT NULL AS "buyerProfileHidden"
    FROM public."User" person
    JOIN auth.users account ON account.id = person.id AND lower(btrim(account.email)) = lower(btrim(person.email))
    JOIN auth.sessions session ON session.user_id = person.id AND session.id = ${sessionId}::uuid
      AND (session.not_after IS NULL OR session.not_after > now())
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = person.id AND status = 'verified') AS works) phone
    LEFT JOIN public."SellerAccess" access ON access."userId" = person.id
    LEFT JOIN public."BuyerProfile" profile ON profile."userId" = person.id
    WHERE person.id = ${userId}::uuid AND person.status = 'ACTIVE'
  `;
  return person;
}

// Supabase Auth on the test's own transaction, for the rules around it. It answers like the real one does (GoTrue 2.197,
// asked by hand), keeps its state in the real tables, and puts every mail into `mails`. The walk
// scripts/local/journey/accounts.mjs goes through the real one.
//
//   const maya = browser();
//   await maya(() => submitSignUp(null, form({ … })));
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { CODE_LENGTH } from "@liber/validators/src/account";
import { expect, vi } from "vitest";
import type { Tx } from "../core/db";
import { scope } from "../test/transaction";

type Mail = { code: string; kind: "email_change" | "recovery" | "signup"; to: string; token: string };
type Row = { banned: boolean; change: string; confirmed: boolean; created: Date; email: string; fits: boolean; id: string };
type Jar = Map<string, string>;

/** Codes that Supabase's own links come back with. They work in the browser that keeps the other half, see returnLink(). */
type Returned = { id: string; redirectType: string | null };
const settings = {
  /** Mails of the project for this hour are used up. */
  noMail: false,
  /** "Require current password when updating", as it is set for the site. */
  wantsPassword: true,
  /** "Secure password change": also a login of the last day. */
  wantsNewLogin: false,
  confirmsAtOnce: false, isDown: false,
};
type Moment = "generateLink" | "linkIsMade" | "notConfirmed" | "resend" | "signUp" | "updateUserById" | "verifyOtp";
export const supabase = {
  ...settings, ids: [] as string[], mails: [] as Mail[], returned: new Map<string, Returned>(),
  /** What somebody else does while Supabase is at work for us: before it changes the account, or right after ("linkIsMade", "notConfirmed", "resend", "verifyOtp"). Happens once. */
  meanwhile: {} as Partial<Record<Moment, () => Promise<unknown>>>,
};
async function meanwhile(moment: Moment) {
  const { [moment]: act, ...others } = supabase.meanwhile;
  supabase.meanwhile = others;
  await act?.();
}

/** Test files run side by side: with one visitor for all of them they would wait for each other's counters. */
const someAddress = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
const visitor = someAddress();

export function freshSupabase() {
  Object.assign(supabase, settings, { ids: [], mails: [], meanwhile: {}, returned: new Map() });
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:9");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  // The one question that goes past the client, see requireAuth().
  vi.stubGlobal("fetch", async () => { if (supabase.isDown) throw new TypeError("fetch failed"); return new Response("{}"); });
}

/** Time goes by for everybody in this test: their mails and codes get older, and their limits run out. */
export async function later(tx: Tx, seconds = 61) {
  await tx.$executeRaw`
    UPDATE app_private.rate_limit_buckets SET expires_at = expires_at - make_interval(secs => ${seconds}), window_started_at = window_started_at - make_interval(secs => ${seconds})
    WHERE updated_at >= now()`;
  await tx.$executeRaw`
    UPDATE auth.users SET confirmation_sent_at = confirmation_sent_at - make_interval(secs => ${seconds}), email_change_sent_at = email_change_sent_at - make_interval(secs => ${seconds}),
      recovery_sent_at = recovery_sent_at - make_interval(secs => ${seconds}) WHERE id = ANY (${supabase.ids}::uuid[])`;
  await tx.$executeRaw`UPDATE auth.one_time_tokens SET created_at = created_at - make_interval(secs => ${seconds}) WHERE user_id = ANY (${supabase.ids}::uuid[])`;
}
/** The newest mail to an address. */
export const mailTo = (email: string): Mail | undefined => supabase.mails.filter(({ to }) => to === email).at(-1);

/** Where an action sends the person, or what it answers. */
export async function goes(action: () => Promise<unknown>) {
  try {
    return await action();
  } catch (error) {
    const [, , path] = String((error as { digest?: string }).digest).split(";");
    if (!path) throw error;
    return path;
  }
}

const browsers = new AsyncLocalStorage<{ address: string; cookies: Jar }>();
const jar = () => browsers.getStore()?.cookies ?? new Map<string, string>();
const SESSION = "sb-test-auth-token";
const VERIFIER = `${SESSION}-code-verifier`;

/** The code in the address after a link of Supabase's own templates, asked for in this browser. */
export function returnLink(asked: Jar, id: string, redirectType: string | null = null) {
  const code = randomUUID();
  supabase.returned.set(code, { id, redirectType });
  asked.set(VERIFIER, code);
  return code;
}

/** Somebody's browser with its own cookies. `far` is for one in another network. */
export function browser({ far = false } = {}) {
  const address = far ? someAddress() : visitor;
  const cookies: Jar = new Map();
  const run = <T>(work: () => T) => browsers.run({ address, cookies }, work);
  return Object.assign(run, { cookies, session: () => cookies.get(SESSION)?.split(" ")[0] ?? null });
}

/**
 * Does something and expects the same answer to the same form twice more: with the cookies from before, as when our
 * answer never arrived and Next.js sends the form once more by itself, and with those it has now, as when the answer broke
 * off after its first bytes and the person presses the button again.
 */
export async function again<T>(who: ReturnType<typeof browser>, act: () => Promise<T>) {
  const before = [...who.cookies];
  const first = await who(act);
  who.cookies.clear();
  for (const [name, value] of before) who.cookies.set(name, value);
  expect(await who(act), "with the cookies from before").toEqual(first);
  expect(await who(act), "with the cookies it has now").toEqual(first);
  return first;
}

/** For vi.mock("next/headers"): the cookies of the browser the test is in. */
export const headersMock = {
  cookies: async () => ({
    delete: (name: string) => void jar().delete(name),
    get: (name: string) => (jar().has(name) ? { name, value: jar().get(name)! } : undefined),
    getAll: () => [...jar()].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar().has(name),
    set: (name: string, value: string) => void jar().set(name, value),
  }),
  headers: async () => new Headers({ "x-vercel-forwarded-for": browsers.getStore()?.address ?? visitor }),
};

const refuse = (code: string, status: number, more = {}) => ({ data: { session: null, user: null }, error: { code, name: "AuthApiError", status, ...more } });
const down = () => ({ data: { session: null, user: null }, error: { name: "AuthRetryableFetchError", status: 0 } });
const database = () => scope.getStore()!.tx;

const SELECT = `SELECT id::text, email, email_change AS change, email_confirmed_at IS NOT NULL AS confirmed, created_at AS created,
  coalesce(banned_until > now(), false) AS banned, coalesce(encrypted_password = extensions.crypt($2, encrypted_password), false) AS fits FROM auth.users`;
const byEmail = async (tx: Tx, email: string, password = "") => (await tx.$queryRawUnsafe<Row[]>(`${SELECT} WHERE email = $1`, email, password))[0];
const byId = async (tx: Tx, id: string, password = "") => (await tx.$queryRawUnsafe<Row[]>(`${SELECT} WHERE id = $1::uuid`, id, password))[0];

const user = ({ confirmed, created, email, id }: Row, identities = 1) => ({ created_at: created.toISOString(), email, email_confirmed_at: confirmed ? "now" : null, id, identities: Array.from({ length: identities }, () => ({})) });
const weak = (password: string) => (password === "password password" ? refuse("weak_password", 422, { reasons: ["pwned"] }) : null);

/** A new password, and a new address from the admin, make every code useless that is still on its way, and the next one may go out at once. */
async function endCodes(tx: Tx, id: string) {
  await tx.$executeRaw`UPDATE auth.users SET confirmation_sent_at = NULL, recovery_sent_at = NULL, email_change_token_current = '', email_change_token_new = '' WHERE id = ${id}::uuid`;
  await tx.$executeRaw`DELETE FROM auth.one_time_tokens WHERE user_id = ${id}::uuid`;
}
async function setPassword(tx: Tx, id: string, password: string) {
  await tx.$executeRaw`UPDATE auth.users SET encrypted_password = extensions.crypt(${password}, extensions.gen_salt('bf', 4)) WHERE id = ${id}::uuid`;
  await endCodes(tx, id);
}

type Sent = "confirmation_sent_at" | "email_change_sent_at" | "recovery_sent_at";
/** One mail a minute for each address, and so many an hour for all of them. Null when it may go out. */
async function noMail(tx: Tx, id: string | null, sent: Sent) {
  const [row] = id ? await tx.$queryRawUnsafe<{ isSoon: boolean | null }[]>(`SELECT ${sent} > now() - interval '1 minute' AS "isSoon" FROM auth.users WHERE id = $1::uuid`, id) : [];
  if (row?.isSoon) return refuse("over_email_send_rate_limit", 429, { message: "For security purposes, you can only request this after 59 seconds." });
  if (supabase.noMail) return refuse("over_email_send_rate_limit", 429, { message: "email rate limit exceeded" });
  if (id) await tx.$executeRawUnsafe(`UPDATE auth.users SET ${sent} = now() WHERE id = $1::uuid`, id);
  return null;
}

async function mail(tx: Tx, id: string, kind: Mail["kind"], type: string, to: string) {
  const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
  const token = `pkce_${createHash("sha224").update(to + code).digest("hex")}`;
  await tx.$executeRaw`DELETE FROM auth.one_time_tokens WHERE user_id = ${id}::uuid AND token_type::text = ${type}`;
  await tx.$executeRaw`INSERT INTO auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to) VALUES (gen_random_uuid(), ${id}::uuid, ${type}::auth.one_time_token_type, ${token}, ${to})`;
  supabase.mails.push({ code, kind, to, token });
  return token;
}

async function mailSignup(tx: Tx, { email, id }: Pick<Row, "email" | "id">) {
  const refusal = await noMail(tx, id, "confirmation_sent_at");
  if (!refusal) await mail(tx, id, "signup", "confirmation_token", email);
  return refusal;
}

/** What the app on every phone shows in these tests. */
export const LOGIN_CODE = "123456";

/** One client. `keeps` is false for the one that checks something in passing and leaves no cookies. */
function client(keeps: boolean) {
  let passing: string | null = null;
  const current = () => (keeps ? jar().get(SESSION) ?? null : passing);
  /** The other half of a link lands in the browser before Supabase is asked, and stays there whatever the answer is. */
  const asksForMail = () => { if (keeps) jar().set(VERIFIER, randomUUID()); };
  async function enter(tx: Tx, row: Row, by: "code" | "password" = "code") {
    const session = randomUUID();
    // The real one knows from the session, too, how somebody got in, but keeps it in a table of its own.
    await tx.$executeRaw`INSERT INTO auth.sessions (id, user_id, created_at, updated_at, tag) VALUES (${session}::uuid, ${row.id}::uuid, now(), now(), ${by})`;
    if (keeps) jar().set(SESSION, `${row.id} ${session}`);
    else passing = `${row.id} ${session}`;
    return { data: { session: { id: session }, user: user((await byId(tx, row.id))!) }, error: null };
  }

  return {
    mfa: {
      async challengeAndVerify({ code, factorId }: { code: string; factorId: string }) {
        const [id, session = null] = current()?.split(" ") ?? [];
        const tx = database();
        if (!id || code !== LOGIN_CODE) return refuse("mfa_verification_failed", 422);
        await tx.$executeRaw`UPDATE auth.mfa_factors SET status = 'verified' WHERE id = ${factorId}::uuid AND user_id = ${id}::uuid`;
        await tx.$executeRaw`UPDATE auth.sessions SET aal = 'aal2' WHERE id = ${session}::uuid`;
        await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${id}::uuid AND coalesce(aal::text, 'aal1') <> 'aal2'`;
        return { data: {}, error: null };
      },
      async enroll({ friendlyName }: { friendlyName: string }) {
        const [id] = current()?.split(" ") ?? [];
        const factorId = randomUUID();
        await database().$executeRaw`INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) VALUES (${factorId}::uuid, ${id}::uuid, ${friendlyName}, 'totp', 'unverified', now(), now(), 'SECRET')`;
        return { data: { id: factorId, totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "SECRET" } }, error: null };
      },
    },
    async exchangeCodeForSession(code: string) {
      const returned = supabase.returned.get(code);
      if (!returned || jar().get(VERIFIER) !== code) return refuse("bad_code_verifier", 400);
      supabase.returned.delete(code);
      const tx = database();
      await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = ${returned.id}::uuid`;
      const { data } = await enter(tx, (await byId(tx, returned.id))!);
      return { data: { ...data, redirectType: returned.redirectType }, error: null };
    },
    async getClaims() {
      const [sub, session_id] = current()?.split(" ") ?? [];
      return sub ? { data: { claims: { session_id, sub } }, error: null } : { data: null, error: null };
    },
    async resend({ email }: { email: string; type: string }) {
      asksForMail();
      if (supabase.isDown) return down();
      const tx = database();
      const row = await byEmail(tx, email);
      const refusal = row && !row.confirmed ? await mailSignup(tx, row) : null;
      await meanwhile("resend");
      return refusal ?? { data: { session: null, user: null }, error: null };
    },
    async resetPasswordForEmail(email: string) {
      asksForMail();
      if (supabase.isDown) return down();
      const tx = database();
      const row = await byEmail(tx, email);
      const refusal = row && await noMail(tx, row.id, "recovery_sent_at");
      if (refusal) return refusal;
      if (row) await mail(tx, row.id, "recovery", "recovery_token", email);
      return { data: {}, error: null };
    },
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      if (supabase.isDown) return down();
      const tx = database();
      const row = await byEmail(tx, email, password);
      if (row?.banned) return refuse("user_banned", 400);
      if (!row?.fits) return refuse("invalid_credentials", 400);
      if (row.confirmed) return enter(tx, row, "password");
      await meanwhile("notConfirmed");
      return refuse("email_not_confirmed", 400);
    },
    async signOut({ scope: whose }: { scope: "local" | "others" }) {
      if (supabase.isDown) return down();
      const [id = null, session = null] = current()?.split(" ") ?? [];
      const tx = database();
      if (whose === "others") await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${id}::uuid AND id <> ${session}::uuid`;
      else {
        await tx.$executeRaw`DELETE FROM auth.sessions WHERE id = ${session}::uuid`;
        if (keeps) for (const name of [SESSION, VERIFIER]) jar().delete(name);
        else passing = null;
      }
      return { error: null };
    },
    async signUp({ email, password }: { email: string; password: string }) {
      asksForMail();
      if (supabase.isDown) return down();
      const tx = database();
      const isWeak = weak(password);
      if (isWeak) return isWeak;
      const there = await byEmail(tx, email);
      if (there?.confirmed) return supabase.confirmsAtOnce ? refuse("user_already_exists", 422) : { data: { session: null, user: user({ ...there, id: randomUUID() }, 0) }, error: null };
      // It keeps the first password.
      if (there) return await mailSignup(tx, there) ?? { data: { session: null, user: user(there) }, error: null };
      const isFull = supabase.confirmsAtOnce ? null : await noMail(tx, null, "confirmation_sent_at");
      if (isFull) return isFull;
      await meanwhile("signUp");
      const id = randomUUID();
      await tx.$executeRaw`SAVEPOINT sign_up`;
      try {
        await tx.$executeRaw`INSERT INTO auth.users (id, email, aud, role, created_at, email_confirmed_at) VALUES (${id}::uuid, ${email}, 'authenticated', 'authenticated', now(), ${supabase.confirmsAtOnce ? new Date() : null}::timestamptz)`;
      } catch {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT sign_up`;
        return refuse("unexpected_failure", 500);
      }
      supabase.ids.push(id);
      await setPassword(tx, id, password);
      const row = (await byId(tx, id))!;
      if (row.confirmed) return enter(tx, row);
      await mailSignup(tx, row);
      return { data: { session: null, user: user(row) }, error: null };
    },
    async updateUser({ current_password, email, password }: { current_password?: string; email?: string; password?: string }) {
      if (email) asksForMail();
      if (supabase.isDown) return down();
      const [id, session = null] = current()?.split(" ") ?? [];
      const tx = database();
      const [me] = await tx.$queryRaw<{ byCode: boolean; has: boolean; isOld: boolean; lacksCode: boolean }[]>`
        SELECT coalesce(session.aal::text, 'aal1') <> 'aal2' AND EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = person.id AND status = 'verified') AS "lacksCode", session.tag = 'code' AS "byCode", encrypted_password IS NOT NULL AS has, session.created_at < now() - interval '1 day' AS "isOld"
        FROM auth.users person JOIN auth.sessions session ON session.user_id = person.id WHERE session.id = ${session}::uuid`;
      if (!id || !me) return refuse("session_not_found", 403);
      if (me.lacksCode) return refuse("insufficient_aal", 401);
      if (password) {
        if (supabase.wantsNewLogin && me.isOld) return refuse("reauthentication_needed", 400);
        if (supabase.wantsPassword && me.has && !me.byCode) {
          if (!current_password) return refuse("current_password_required", 400);
          if (!(await byId(tx, id, current_password))!.fits) return refuse("current_password_invalid", 400);
        }
        if ((await byId(tx, id, password))!.fits) return refuse("same_password", 422);
        const isWeak = weak(password);
        if (isWeak) return isWeak;
        await setPassword(tx, id, password);
        await this.signOut({ scope: "others" });
      }
      if (email) {
        if (await byEmail(tx, email)) return refuse("email_exists", 422);
        const refusal = await noMail(tx, id, "email_change_sent_at");
        if (refusal) return refusal;
        const me = (await byId(tx, id))!;
        const [old, fresh] = [await mail(tx, id, "email_change", "email_change_token_current", me.email), await mail(tx, id, "email_change", "email_change_token_new", email)];
        await tx.$executeRaw`UPDATE auth.users SET email_change = ${email}, email_change_token_current = ${old}, email_change_token_new = ${fresh} WHERE id = ${id}::uuid`;
      }
      return { data: { user: user((await byId(tx, id))!) }, error: null };
    },
    async verifyOtp({ email, token, token_hash, type }: { email?: string; token?: string; token_hash?: string; type: string }) {
      if (supabase.isDown) return down();
      const tx = database();
      if (email && type !== "email_change" && (await byEmail(tx, email))?.banned) return refuse("user_banned", 403);
      const hash = token_hash ?? `pkce_${createHash("sha224").update(`${email}${token}`).digest("hex")}`;
      const [found] = await tx.$queryRaw<{ id: string; kind: string }[]>`
        SELECT user_id::text AS id, token_type::text AS kind FROM auth.one_time_tokens WHERE token_hash = ${hash} AND created_at > (now() AT TIME ZONE 'utc') - interval '1 hour'`;
      const fits = found && (type === "email" ? found.kind !== "reauthentication_token" : type === "signup" ? found.kind === "confirmation_token"
        : type === "recovery" ? found.kind === "recovery_token" : found.kind.startsWith("email_change"));
      if (!fits) return refuse("otp_expired", 403);
      const row = (await byId(tx, found.id))!;
      if (row.banned) return refuse("user_banned", 403);
      await tx.$executeRaw`DELETE FROM auth.one_time_tokens WHERE token_hash = ${hash}`;
      if (type !== "email_change") {
        await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = ${row.id}::uuid`;
        const entered = await enter(tx, row);
        await meanwhile("verifyOtp");
        return entered;
      }
      await tx.$executeRawUnsafe(`UPDATE auth.users SET ${found.kind} = '' WHERE id = $1::uuid`, row.id);
      const [{ open }] = await tx.$queryRaw<[{ open: boolean }]>`SELECT email_change_token_current <> '' OR email_change_token_new <> '' AS open FROM auth.users WHERE id = ${row.id}::uuid`;
      if (open) return { data: { session: null, user: null }, error: null };
      await tx.$executeRaw`UPDATE auth.users SET email = email_change, email_change = '' WHERE id = ${row.id}::uuid`;
      return enter(tx, row);
    },
  };
}

const admin = {
  mfa: {
    async deleteFactor({ id, userId }: { id: string; userId: string }) {
      await database().$executeRaw`DELETE FROM auth.mfa_factors WHERE id = ${id}::uuid AND user_id = ${userId}::uuid`;
      return { data: { id }, error: null };
    },
  },
  async generateLink({ email }: { email: string; type: "magiclink" }) {
    await meanwhile("generateLink");
    const tx = database();
    const row = (await byEmail(tx, email))!;
    const token = await mail(tx, row.id, "recovery", "recovery_token", email);
    supabase.mails.pop();
    await tx.$executeRaw`UPDATE auth.users SET recovery_sent_at = now() WHERE id = ${row.id}::uuid`;
    await meanwhile("linkIsMade");
    return { data: { properties: { hashed_token: token }, user: user(row) }, error: null };
  },
  async updateUserById(id: string, { email, password }: { email?: string; password?: string }) {
    if (supabase.isDown) return down();
    await meanwhile("updateUserById");
    const tx = database();
    const isWeak = password && weak(password);
    if (isWeak) return isWeak;
    if (password) {
      await setPassword(tx, id, password);
      await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${id}::uuid`;
    }
    if (email) {
      await tx.$executeRaw`UPDATE auth.users SET email = ${email} WHERE id = ${id}::uuid`;
      await endCodes(tx, id);
    }
    return { data: { user: user((await byId(tx, id))!) }, error: null };
  },
};

/** For vi.mock("../supabase") and vi.mock("@supabase/supabase-js"). */
export const supabaseMock = { createSupabaseAdminClient: () => ({ auth: { admin } }), sessionAuth: async () => client(true) };
export const clientMock = { createClient: () => ({ auth: client(false) }) };

/** An account of last month whose address is confirmed, whose password is known, and which was used yesterday. */
export async function account(tx: Tx, { banned = false, confirmed = true, email, name = "Maya Rivera", password, roles = ["BUYER"] }: {
  banned?: boolean; confirmed?: boolean; email: string; name?: string; password: string; roles?: ("ADMIN" | "BUYER" | "SELLER")[];
}) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO auth.users (id, email, aud, role, created_at, email_confirmed_at, banned_until) VALUES (${id}::uuid, ${email}, 'authenticated', 'authenticated', now() - interval '30 days', ${confirmed ? new Date() : null}::timestamptz, ${banned ? new Date("2100-01-01") : null}::timestamptz)`;
  supabase.ids.push(id);
  await setPassword(tx, id, password);
  const lastActiveAt = confirmed ? new Date(Date.now() - 24 * 60 * 60_000) : null;
  await tx.user.update({ data: { lastActiveAt, name, roles, ...(banned ? { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Asked buyers for money" } : {}) }, where: { id } });
  return id;
}

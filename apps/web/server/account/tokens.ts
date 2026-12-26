import { prisma } from "@liber/db";
import { createHash } from "node:crypto";
import { seal, unseal } from "./sealed";

/** What Supabase calls the codes and links in our mails. */
const TOKENS = {
  email_change: ["email_change_token_current", "email_change_token_new"], recovery: ["recovery_token"], signup: ["confirmation_token"],
} as const;
type LinkKind = keyof typeof TOKENS;
const isKind = (value: unknown): value is LinkKind => typeof value === "string" && Object.hasOwn(TOKENS, value);

/** What a link in one of our mails is for, looked up while it was good. */
export type Link = {
  /** The address the account had then. */
  email: string;
  kind: LinkKind;
  /** The mailbox it went to: another one when the account is moving. */
  sentTo: string;
  token: string;
  userId: string;
};

/** Looks at a link without using it up, because mail programs open links too. Null when it is used, old or not ours. */
export async function linkBehind(token: unknown, type: unknown): Promise<Link | null> {
  const kind = type === "email" ? "signup" : type;
  return isKind(kind) && typeof token === "string" && /^[\w-]{20,200}$/.test(token) ? find([token], kind) : null;
}

/** The link that stands in the same mail as this code, whether that mail was for a sign-up or a new password. Supabase keeps both as one hash. */
export async function linkOfCode(email: string, code: string) {
  const hash = createHash("sha224").update(email + code).digest("hex");
  const hashes = [hash, `pkce_${hash}`];
  return await find(hashes, "recovery") ?? find(hashes, "signup");
}

async function find<Kind extends LinkKind>(hashes: string[], kind: Kind) {
  const [link] = await prisma.$queryRaw<(Link & { kind: Kind })[]>`
    SELECT account.email, ${kind} AS kind, token.relates_to AS "sentTo", token.token_hash AS token, account.id::text AS "userId"
    FROM auth.one_time_tokens token JOIN auth.users account ON account.id = token.user_id
    WHERE token.token_hash = ANY (${hashes}::text[]) AND token.token_type::text = ANY (${[...TOKENS[kind]]}::text[])
      AND token.created_at > (now() AT TIME ZONE 'utc') - interval '1 hour'`;
  return link ?? null;
}

/**
 * Goes along with the form on the page of a link. A browser that lost our answer sends its form again, and then the
 * link itself is used up, but this still says whose it was: enough to see that everything is done.
 */
export const sealLink = (link: Link) => seal("link", link, 60 * 60);
export const openLink = (sealed: string) => unseal<Link>("link", sealed);

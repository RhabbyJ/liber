// The admins of the local database have an authenticator app as well: this. Its secret is published here and opens nothing else.
//
//   npm run dev -- code            the code that admin@liber.test enters after the password right now
import { createHmac } from "node:crypto";

export const LOGIN_SECRET = "LIBERDOORLOCALTESTSONLYLIBERDOOR";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** What an authenticator app shows for a secret: six digits that change every 30 seconds (RFC 6238). */
export function loginCode(secret = LOGIN_SECRET, now = Date.now()) {
  const bits = [...secret].map((letter) => LETTERS.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hash = createHmac("sha1", key).update(step).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** So that nobody has to scan anything to work here. */
export const giveLoginCodes = (client, userIds) => client.query(`INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  SELECT gen_random_uuid(), id, 'Local test', 'totp', 'verified', now(), now(), $2 FROM public."User"
  WHERE id = ANY($1::uuid[]) AND NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = "User".id AND status = 'verified')`, [userIds, LOGIN_SECRET]);

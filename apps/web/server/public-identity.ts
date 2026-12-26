import { createHash } from "node:crypto";

/** The short code beside a name. It stays the same for good, and nobody can work out the account's id from it. */
export function publicIdentityCode(userId: string) {
  return createHash("sha256").update(`liber:public-identity:${userId}`).digest("hex").slice(0, 12).toUpperCase();
}

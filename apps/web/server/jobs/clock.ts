import { createHash, timingSafeEqual } from "node:crypto";

/** Only the clock knows CRON_SECRET. Comparing hashes takes the same time whatever is wrong; without a secret nobody gets in. */
export function isTheClock(authorization: string | null, secret = process.env.CRON_SECRET) {
  if (!secret || !authorization) return false;
  const [given, wanted] = [authorization, `Bearer ${secret}`].map((text) => createHash("sha256").update(text).digest());
  return timingSafeEqual(given, wanted);
}

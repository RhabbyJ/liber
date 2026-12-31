import { createHmac } from "node:crypto";

/** Every address lookup costs money, so nothing that runs by itself may ask: the walk takes the whole share of the day first. */
export async function withoutLookups(db, run) {
  // As server/core/limit.ts writes it down, with the pepper of the local site.
  const row = ["address-lookup", createHmac("sha256", "placeholder-local-only-at-least-32-characters").update("everybody").digest("hex")];
  const { rows: [before] } = await db.query("SELECT hit_count, expires_at FROM app_private.rate_limit_buckets WHERE namespace = $1 AND key_hash = $2", row);
  await db.query(`INSERT INTO app_private.rate_limit_buckets (namespace, key_hash, hit_count, window_seconds, window_started_at, expires_at, updated_at)
    VALUES ($1, $2, 3000, 86400, now(), now() + interval '1 day', now()) ON CONFLICT (namespace, key_hash) DO UPDATE SET hit_count = 3000, window_seconds = 86400, expires_at = excluded.expires_at`, row);
  try {
    await run();
  } finally {
    await (before
      ? db.query("UPDATE app_private.rate_limit_buckets SET hit_count = $3, expires_at = $4 WHERE namespace = $1 AND key_hash = $2", [...row, before.hit_count, before.expires_at])
      : db.query("DELETE FROM app_private.rate_limit_buckets WHERE namespace = $1 AND key_hash = $2", row));
  }
}

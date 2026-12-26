import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { authOf, fetchBegunWithin, fetchWithin } from "./auth-client";

/** Files are larger than sign-in answers. */
const STORAGE_TIMEOUT_MS = 20_000;

/** The person in this browser, for signing in and out only: every table is read through Prisma. Null while Supabase is not set up. */
export async function sessionAuth() {
  const [store, visitor] = await Promise.all([cookies(), headers()]);
  return authOf(visitor, {
    getAll: () => store.getAll(),
    setAll(changes) {
      try {
        for (const { name, options, value } of changes) store.set(name, value, options);
      } catch {
        // A page cannot set cookies. proxy.ts has already renewed the session for this request.
      }
    },
  });
}

/** The service role: private files and account administration. It passes every database rule, so check the person first. `streams`: for a file that is handed on while it comes. */
export function createSupabaseAdminClient({ streams = false } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (streams ? fetchBegunWithin : fetchWithin)(STORAGE_TIMEOUT_MS) },
  });
}

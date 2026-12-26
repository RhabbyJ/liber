import { createServerClient, type CookieMethodsServer, type CookieOptionsWithName, type SetAllCookies } from "@supabase/ssr";
import { AuthRetryableFetchError, createClient } from "@supabase/supabase-js";
import { isIP } from "node:net";
import { clientIpFromHeaders } from "./rate-limit";

/** Supabase answers in well under a second. After this long something is wrong, and the page should say so. */
const AUTH_TIMEOUT_MS = 5_000;

/** So long a browser stays logged in after the last visit: every new token begins it again. */
const KEPT_FOR = 60 * 24 * 60 * 60;
/** No script on the page ever needs the session, so none can read it. */
const sessionCookieOptions: CookieOptionsWithName = {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};

/**
 * Supabase Auth is always asked by our server, with its own key: Supabase's bot check lets only that one pass, so nobody who
 * goes past this site can sign up, try passwords or have mails sent. It is told the visitor's address, too, so its limits
 * count people and not our server. The same key opens every table: only `auth` may leave this file.
 */
function ourServer(headers: Pick<Headers, "get">) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const address = clientIpFromHeaders(headers).replace("/64", "");
  const visitor: Record<string, string> = isIP(address) ? { "Sb-Forwarded-For": address } : {};
  return { global: { fetch: renewed, headers: visitor }, key, url };
}

/** The library throws a session away when its renewal is refused for whatever reason. One that says nothing about the person must look like an outage. */
const renewed: typeof fetch = async (input, init) => {
  const answer = await fetchWithin()(input, init);
  return String(input instanceof Request ? input.url : input).includes("grant_type=refresh_token") && isAuthOutage(answer) ? new Response(null, { status: 503 }) : answer;
};

/** For the person whose cookies these are. What it does lands in them. Null while Supabase is not set up. */
export function authOf(headers: Pick<Headers, "get">, cookies: CookieMethodsServer) {
  const ours = ourServer(headers);
  if (!ours) return null;
  // The library keeps every session for 400 days, whatever its options say. Zero means that the cookie goes.
  const setAll: SetAllCookies = (changes, extra) => cookies.setAll?.(
    changes.map((change) => (change.options.maxAge ? { ...change, options: { ...change.options, maxAge: KEPT_FOR } } : change)), extra,
  );
  const { auth } = createServerClient(ours.url, ours.key, { cookieOptions: sessionCookieOptions, cookies: { ...cookies, setAll }, global: ours.global });
  // It would go on trying to renew a session for half a minute, and every page waits for this.
  const getClaims = auth.getClaims.bind(auth);
  auth.getClaims = (...asked) => inTime(getClaims(...asked));
  return auth;
}

async function inTime<Answer>(answer: Promise<Answer>) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<{ data: null; error: AuthRetryableFetchError }>((resolve) => {
    timer = setTimeout(() => resolve({ data: null, error: new AuthRetryableFetchError("Supabase Auth did not answer in time.", 0) }), AUTH_TIMEOUT_MS);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Checks a password or a code in passing and leaves nobody's cookies behind. */
export function passingAuthOf(headers: Pick<Headers, "get">) {
  const ours = ourServer(headers);
  return ours && createClient(ours.url, ours.key, { auth: { autoRefreshToken: false, persistSession: false }, global: ours.global }).auth;
}

export function fetchWithin(milliseconds = AUTH_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(milliseconds);
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  };
}

/** For a file: only its beginning has to come in time. However long the rest takes on a slow line, it is on its way. */
export function fetchBegunWithin(milliseconds: number): typeof fetch {
  return async (input, init) => {
    const begun = new AbortController();
    const timer = setTimeout(() => begun.abort(new DOMException("Nothing came in time.", "TimeoutError")), milliseconds);
    try {
      return await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, begun.signal]) : begun.signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Supabase could not be asked, which says nothing about whether the person is signed in. */
export function isAuthOutage(error: unknown) {
  const { name, status } = (error ?? {}) as { name?: string; status?: number };
  return name === "AuthRetryableFetchError" || status === 429 || (typeof status === "number" && status >= 500);
}

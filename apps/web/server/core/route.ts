import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { hasRole, type AppRole, type SessionUser } from "../authz";
import { readBoundedJson, RequestBodyError } from "../request-body";
import { isRequestSameOrigin } from "../request-origin";
import { getSessionUser } from "../session";
import { AppError, notFound, signedOut } from "./errors";
import { parseInput } from "./input";
import { limit, type Limit } from "./limit";
import { asOutage } from "./outage";
import { samePersonAsRequest } from "./person";
import { reportError } from "./report";

type Options<Body extends z.ZodType, Params extends z.ZodType, Query extends z.ZodType> = {
  body?: Body;
  /** Counted per person. */
  limit?: Limit;
  /** Largest JSON body, in bytes. */
  maxBytes?: number;
  /** A fixed label for the log: the method and the route pattern. */
  name: string;
  params?: Params;
  query?: Query;
  role?: AppRole;
};

type Context<Body extends z.ZodType, Params extends z.ZodType, Query extends z.ZodType> = {
  body: z.output<Body>;
  params: z.output<Params>;
  query: z.output<Query>;
  request: NextRequest;
  user: SessionUser;
};

const PRIVATE = { "Cache-Control": "private, no-store" };

export function privateJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { headers: { ...PRIVATE, ...headers }, status });
}

/**
 * A JSON route for signed-in people: same origin for anything that changes, the person the page was made for, allowed,
 * within its limit, input checked, then `run`. It returns the JSON body, or a Response of its own. The answer is never
 * cached or shared.
 */
export function route<
  Body extends z.ZodType = z.ZodUndefined, Params extends z.ZodType = z.ZodUndefined, Query extends z.ZodType = z.ZodUndefined,
>(options: Options<Body, Params, Query>, run: (context: Context<Body, Params, Query>) => Promise<unknown>) {
  return async (request: NextRequest, segment?: { params: Promise<unknown> }): Promise<Response> => {
    try {
      const reading = request.method === "GET" || request.method === "HEAD";
      if (!reading && !isRequestSameOrigin(request)) throw new AppError("FORBIDDEN", "This request came from another site.");
      const user = await getSessionUser();
      if (!user) throw signedOut();
      samePersonAsRequest(user.id, request.headers);
      if (options.role && !hasRole(user, options.role)) throw notFound();
      if (options.limit) await limit(options.limit, user.id);
      // An id that cannot exist gets the same answer as one that does not.
      const params = options.params ? options.params.safeParse(await segment?.params) : null;
      if (params && !params.success) throw notFound();
      const result = await run({
        body: (options.body ? parseInput(options.body, await readBoundedJson(request, options.maxBytes ?? 16 * 1024)) : undefined) as z.output<Body>,
        params: params?.data as z.output<Params>,
        query: (options.query ? parseInput(options.query, Object.fromEntries(request.nextUrl.searchParams)) : undefined) as z.output<Query>,
        request,
        user,
      });
      return result instanceof Response ? result : privateJson(result ?? { ok: true });
    } catch (error) {
      unstable_rethrow(error);
      const answer = await errorResponse(options.name, error);
      // A link to a file opened in a tab of its own: there a person reads it.
      return request.headers.get("sec-fetch-dest") === "document" ? inWords(answer) : answer;
    }
  };
}

async function inWords(answer: Response) {
  const headers = new Headers(answer.headers);
  headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(((await answer.json()) as { error: string }).error, { headers, status: answer.status });
}

/** The JSON answer to an error, for routes that cannot use `route()` (webhooks, uploads of raw bytes). */
export async function errorResponse(name: string, thrown: unknown) {
  const error = asOutage(thrown);
  if (error instanceof RequestBodyError) return privateJson({ code: "INVALID", error: error.message }, error.status);
  if (error instanceof AppError) {
    if (error.code === "UNAVAILABLE" && error.cause) await reportError(`${name} could not reach something.`, error.cause);
    return privateJson(
      { code: error.code, error: error.message, ...(error.errors ? { errors: error.errors } : {}) },
      error.status,
      error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {},
    );
  }
  await reportError(`${name} failed.`, error);
  return privateJson({ code: "FAILED", error: "Something went wrong on our side. Try again." }, 500);
}

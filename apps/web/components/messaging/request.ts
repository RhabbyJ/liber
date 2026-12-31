import { deadline } from "../../lib/deadline";
import { currentPerson, PERSON_HEADER } from "../../lib/whose-tab";
import { setReach } from "./state";

/** What went wrong, as components/ui shows it: the server's code, "" when nothing came back, and words for the person. */
export type Problem = { code: string; message: string };

/** A refusal or a lost connection. */
export class RequestError extends Error implements Problem {
  /** Nothing was wrong with the request itself, so sending it again later can work. */
  readonly passing: boolean;

  /** `retryAfter`: so many seconds later it can work, when the server knows. */
  constructor(message: string, readonly status: number, readonly code = "", readonly retryAfter = 0) {
    super(message);
    this.name = "RequestError";
    this.passing = status === 0 || status === 408 || status === 429 || status >= 500;
  }
}

/** What is over a minute later, or once LiberDoor takes this browser for the same person again. Everything else was said for good. */
export const isPassing = ({ code }: Problem) => ["", "FAILED", "OTHER_PERSON", "RATE_LIMITED", "SIGNED_OUT", "UNAVAILABLE"].includes(code);

export function problemOf(error: unknown): Problem {
  return error instanceof RequestError ? { code: error.code, message: error.message } : { code: "", message: "This couldn't be loaded. Try again." };
}

/** No answer for so long counts as a lost connection. */
const ANSWER_MS = 15_000;

/** Calls one of the site's own routes and gives back its JSON. Every answer, and every missing one, tells whether LiberDoor can be reached. */
export async function request<T = unknown>(path: string, { body, method = body === undefined ? "GET" : "POST", signal }: {
  body?: unknown; method?: "GET" | "PATCH" | "POST"; signal?: AbortSignal;
} = {}): Promise<T> {
  let response: Response | undefined;
  let answer: Record<string, unknown> | null = null;
  try {
    response = await fetch(path, {
      // What somebody sends still arrives when they close the page in the same moment.
      ...(body === undefined ? {} : { body: JSON.stringify(body), keepalive: true }),
      cache: "no-store", headers: { [PERSON_HEADER]: currentPerson(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      method, signal: deadline(ANSWER_MS, signal),
    });
    answer = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (response?.ok && answer) {
    setReach("");
    return answer as T;
  }
  const status = response && !response.ok ? response.status : 0;
  const code = String(answer?.code ?? "");
  if (code === "SIGNED_OUT" || code === "OTHER_PERSON") setReach("out");
  // When LiberDoor fails at one thing that somebody sends, it is still there. When it cannot even be read, it is not.
  else if ([0, 408, 502, 503, 504].includes(status) || (status >= 500 && method === "GET")) setReach("away");
  else if (status < 500) setReach("");
  // That there is no connection is said by the page itself.
  const words = typeof answer?.error === "string" ? answer.error : navigator.onLine ? "LiberDoor isn't answering right now. Try again."
    : `${body === undefined ? "This couldn't be loaded" : "That didn't go through"}. Try again when you're connected.`;
  throw new RequestError(words, status, code, Number(response?.headers.get("Retry-After") ?? 0));
}

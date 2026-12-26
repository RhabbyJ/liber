/** Ends a request after so many milliseconds, or as soon as `signal` does. */
export function deadline(ms: number, signal?: AbortSignal): AbortSignal {
  const late = AbortSignal.timeout(ms);
  if (!signal) return late;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([late, signal]);
  // Safari before 17.4 and Firefox before 124.
  const either = new AbortController();
  for (const one of [late, signal]) {
    if (one.aborted) either.abort(one.reason);
    else one.addEventListener("abort", () => either.abort(one.reason), { once: true });
  }
  return either.signal;
}

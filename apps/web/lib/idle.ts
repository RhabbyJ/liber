/**
 * Runs once the browser has nothing better to do, and after `within` milliseconds in any case. Safari does not tell of such
 * moments, so there it is a short while. Returns what calls it off.
 */
export function whenIdle(run: () => void, within = 2_000) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: within });
    return () => cancelIdleCallback(id);
  }
  const timer = setTimeout(run, 300);
  return () => clearTimeout(timer);
}

const MAX_RETRY_DELAY_MS = 60_000;

/**
 * Asks again and again, one request at a time, and slower while it fails. `recover()` asks now; while an answer is still
 * under way, once more after it, because that answer may be older than what happened. `replan()` only counts the interval
 * from now, for when it has become another one.
 */
export function createRecoveryPolling({
  canRefresh,
  intervalMs,
  refresh,
}: {
  canRefresh: () => boolean;
  intervalMs: () => number;
  refresh: () => Promise<boolean>;
}) {
  let disposed = false;
  let inFlight = false;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    if (disposed) return;
    clearTimeout(timer);
    const base = Math.min(MAX_RETRY_DELAY_MS, intervalMs() * 2 ** failures);
    timer = setTimeout(() => { void run(); }, Math.min(MAX_RETRY_DELAY_MS, base * (1 + Math.random() * 0.2)));
  }

  async function run() {
    if (disposed || inFlight) return;
    if (!canRefresh()) {
      schedule();
      return;
    }
    inFlight = true;
    try {
      failures = await refresh() ? 0 : Math.min(failures + 1, 6);
    } catch {
      failures = Math.min(failures + 1, 6);
    }
    inFlight = false;
    if (again) recover();
    else schedule();
  }

  function recover() {
    if (disposed) return;
    again = inFlight;
    if (again) return;
    failures = 0;
    clearTimeout(timer);
    void run();
  }

  schedule();
  return {
    recover,
    replan() {
      if (!inFlight) schedule();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}

import { inTransaction, type Tx } from "../core/db";

/** Work nobody clicks for: expiring, reminding, cleaning up. The runner records every run, and one that fails stops no other. */
export type Job = {
  /** Minutes between runs. */
  every: number;
  /** Shown on the admin health page. */
  name: string;
  /**
   * Works in small transactions, takes the oldest first, and stops at `deadline`: what is left waits for the next run.
   * Running twice at once must do no harm. Returns what it did, as counts under the words an admin reads:
   * { expired: 3, reminded: 1 }.
   */
  run: (context: { deadline: number; now: Date }) => Promise<Record<string, number>>;
  /** The longest one run may take. 20 when left out. */
  seconds?: number;
};

/** Batch after batch, until one is not full or the time is up. Returns how many there were. */
export async function repeat(deadline: number, size: number, batch: () => Promise<number>) {
  let total = 0;
  for (let done = size; done === size && Date.now() < deadline; total += done) done = await batch();
  return total;
}

/**
 * Whatever is due, one after the other, each in a transaction of its own. `take` finds the next one and holds it (FOR
 * UPDATE … SKIP LOCKED, LIMIT 1), without the ids in `skip`; `work` deals with it. One that fails is undone by itself and
 * left for the next run, so it holds up nobody behind it, and the run ends with its error. `work` answers false when there
 * was nothing to do for it after all. Returns how many were done.
 */
export async function eachDue<Row extends { id: string }>(
  deadline: number, take: (tx: Tx, skip: string[]) => Promise<Row[]>, work: (tx: Tx, row: Row) => Promise<unknown>,
) {
  const skip: string[] = [];
  let done = 0;
  let problem: unknown;
  while (Date.now() < deadline) {
    const now: { row?: Row } = {};
    try {
      const worked = await inTransaction(async (tx) => {
        [now.row] = await take(tx, skip);
        return now.row && await work(tx, now.row);
      });
      if (!now.row) break;
      if (worked === false) skip.push(now.row.id);
      else done += 1;
    } catch (error) {
      if (!now.row) throw error;
      skip.push(now.row.id);
      problem ??= error;
    }
  }
  if (problem) throw problem;
  return done;
}

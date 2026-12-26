import { prisma as real } from "@liber/db";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Tx } from "../core/db";

/** `later`: what the site does after answering. */
type Scope = { later: Promise<unknown>[]; savepoints: number; tx: Tx };

/** The transaction of the test that is running, see undone() in database.ts. */
export const scope = new AsyncLocalStorage<Scope>();

/** `prisma` as server code sees it during a test: everything lands in the test's own transaction. */
export function insideTheTest(prisma: typeof real) {
  return new Proxy(prisma, {
    get(target, key) {
      const current = scope.getStore();
      if (!current) return Reflect.get(target, key) as unknown;
      if (key !== "$transaction") return Reflect.get(current.tx, key) as unknown;
      return async (work: ((tx: Tx) => Promise<unknown>) | Promise<unknown>[]) => {
        if (typeof work !== "function") {
          const results: unknown[] = [];
          for (const step of work) results.push(await step);
          return results;
        }
        // A transaction inside the test's transaction: undone on its own when it fails, like a real one.
        const savepoint = `nested_${(current.savepoints += 1)}`;
        await current.tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`);
        try {
          return await work(current.tx);
        } catch (error) {
          await current.tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          throw error;
        }
      };
    },
  });
}

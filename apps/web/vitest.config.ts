import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const DATABASE = "**/*.database.test.ts";
/** The first locks the county's places, which every buyer needs, and the second measures time. They run one by one, after the rest. */
const ALONE = ["server/areas/regions.database.test.ts", "server/search/speed.database.test.ts"];

const shared = {
  // Next.js compiles pages itself. Here a test may look at what a page returns.
  oxc: { jsx: { runtime: "automatic" as const } },
  resolve: {
    alias: {
      // Next.js enforces `import "server-only"` at compile time and does not
      // need the package installed; tests import server modules directly.
      "server-only": fileURLToPath(import.meta.resolve("next/dist/compiled/server-only/empty.js")),
    },
  },
};
const onDatabase = { setupFiles: ["./server/test/setup.ts"], testTimeout: 60_000 };

// `npm run test:database` (mode "database") runs the *.database.test.ts files on the local database; the rest needs none.
export default defineConfig(({ mode }) => (mode === "database"
  ? {
    test: {
      projects: [
        { ...shared, test: { ...onDatabase, exclude: [...configDefaults.exclude, ...ALONE], include: [DATABASE], name: "together", sequence: { groupOrder: 0 } } },
        { ...shared, test: { ...onDatabase, fileParallelism: false, include: ALONE, name: "alone", sequence: { groupOrder: 1 } } },
      ],
    },
  }
  // Some work through thousands of cases, which takes a busy computer more than the usual five seconds.
  : { ...shared, test: { exclude: [...configDefaults.exclude, DATABASE], testTimeout: 20_000 } }));

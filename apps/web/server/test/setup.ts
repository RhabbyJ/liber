// Loaded before every *.database.test.ts file: server code runs as it does on the site, except that the database is
// the test's transaction, the signed-in person is whoever the test says, and Next.js has no request.
import { vi } from "vitest";

vi.mock("@liber/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("@liber/db")>();
  const { insideTheTest } = await import("./transaction");
  return { ...real, prisma: insideTheTest(real.prisma) };
});
vi.mock("../session", async () => {
  const [{ sessionModuleMock }, { whoIsSignedIn }] = await Promise.all([import("../session-mock.test-helper"), import("./people")]);
  return sessionModuleMock(whoIsSignedIn);
});
vi.mock("next/server", async (importOriginal) => {
  const { scope } = await import("./transaction");
  return {
    ...await importOriginal<typeof import("next/server")>(),
    // What the site does after answering begins at once, so a test can look at it, and undone() waits for it.
    after: (work: (() => unknown) | Promise<unknown>) => { scope.getStore()?.later.push(Promise.resolve(typeof work === "function" ? work() : work)); },
    connection: async () => undefined,
  };
});
vi.mock("next/cache", () => ({ refresh: vi.fn(), revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ delete: vi.fn(), get: () => undefined, getAll: () => [], has: () => false, set: vi.fn() }),
  headers: async () => new Headers(),
}));

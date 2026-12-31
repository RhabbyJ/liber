import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { seal } from "./sealed";

const cookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (cookies.has(name) ? { name, value: cookies.get(name)! } : undefined) }),
  headers: async () => new Headers(),
}));

it("says to whoever comes from a mail that LiberDoor can't be reached while the database is away", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:9/postgres"); // the port where nothing listens
  const [{ openedLink }, { mayChoosePassword }] = await Promise.all([import("./links"), import("./passwords")]);
  const token = "a".repeat(56);
  cookies.set("liber-new-password", seal("new-password", { token, userId: randomUUID() }, 60));
  await expect(openedLink({ token, type: "signup" }, { address: "10.0.0.1" })).rejects.toMatchObject({ code: "UNAVAILABLE" });
  await expect(mayChoosePassword()).rejects.toMatchObject({ code: "UNAVAILABLE" });
});

import { notFound, redirect } from "next/navigation";
import { logInAgainFor } from "../lib/login-link";
import { hasRole, type AppRole, type SessionUser } from "./authz";

/**
 * Test double for ./session driven by a mocked getSessionUser. Its
 * requireSessionRole keeps the real contract (login without a session, nothing
 * here for another role), so guarded server code is exercised end to end. Use it from a vi.mock factory:
 *
 *   vi.mock("./session", async () =>
 *     (await import("./session-mock.test-helper")).sessionModuleMock(mocks.session));
 */
export function sessionModuleMock(getSessionUser: () => Promise<SessionUser | null>) {
  return {
    getSessionUser,
    async requireUser(next: string) {
      return await getSessionUser() ?? redirect(logInAgainFor(next));
    },
    async requireSessionRole(role: AppRole, next = "") {
      const user = await getSessionUser();
      if (!user) redirect(logInAgainFor(next));
      if (!hasRole(user, role)) return user.roles.length ? notFound() : redirect("/account");
      return user;
    },
  };
}

/** A signed-in person for unit tests; name only what the test is about. */
export function testUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    avatarVariant: null, buyerProfile: null, email: "person@liber.test", id: "11111111-1111-4111-8111-111111111111", name: "Test Person",
    roles: ["BUYER"], sellerStatus: null, ...overrides,
  };
}

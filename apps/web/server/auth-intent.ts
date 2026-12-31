import type { SignupRole } from "@liber/validators/src/account";
import { logInAgainFor } from "../lib/login-link";
import { hasRole, type SessionUser } from "./authz";

type Person = Pick<SessionUser, "roles">;

/** Where somebody starts. Without a role there is one question left to answer, on the account page. */
export function defaultPathForSessionUser(user: Person) {
  if (hasRole(user, "BUYER")) return "/buyer/profile";
  if (hasRole(user, "SELLER")) return "/seller/properties";
  if (hasRole(user, "ADMIN")) return "/admin";
  return "/account";
}

/**
 * Where somebody goes after signing in: on to `next`, else to their own start. A page of the other side of LiberDoor says
 * itself that this account is not for it. Only somebody new (`first`) is spared that, and the map, where a buyer has
 * nothing to do yet.
 */
export function pathForSignedInAuthIntent(user: Person, { first = false, next = "" }: { first?: boolean; next?: string }) {
  if (next && user.roles.length && !isSignInPage(next) && !(first && !canBeginAt(user, next))) return next;
  const start = defaultPathForSessionUser(user);
  // What somebody has looked for on the map are the first answers of their profile.
  const [page, search] = next.split("#")[0]!.split("?");
  if (first && start === "/buyer/profile" && page === "/" && search) return `${start}?from=${encodeURIComponent(search)}`;
  return first && start === "/seller/properties" ? "/seller/properties/new" : start;
}

function canBeginAt(user: Person, next: string) {
  if (lies(next, "/buyer")) return hasRole(user, "BUYER");
  return hasRole(user, "SELLER") || !(lies(next, "/seller") || lies(next, "/"));
}

/** The start of the side that somebody asks for and their account is not for. */
export function sideNotTheirs({ roles }: Person, wanted?: SignupRole) {
  if ((wanted === "seller" || wanted === "both") && !roles.includes("SELLER")) return "/seller/properties";
  if ((wanted === "buyer" || wanted === "both") && !roles.includes("BUYER")) return "/buyer/profile";
  return undefined;
}

/**
 * Where a page for guests leads somebody who is logged in by now, in another tab for example. A dialog (`over`) lies on a
 * page with a guest's frame, so from there it takes a new document, see app/login/again/route.ts.
 */
export const pastSignIn = (user: Person, { next, over }: { next: string; over: boolean }) => (over ? logInAgainFor(next) : pathForSignedInAuthIntent(user, { next }));

/** These pages are for people who are not in yet; coming back to one would go round in circles. */
export const isSignInPage = (next: string) => ["/auth", "/forgot-password", "/login", "/logout", "/reset-password", "/signup"].some((page) => lies(next, page));

function lies(path: string, under: string) {
  const [pathname = "/"] = path.split(/[?#]/, 1);
  return pathname === under || pathname.startsWith(`${under}/`);
}

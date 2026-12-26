import type { ReactNode } from "react";
import { getSessionUser, requireSessionRole } from "../../server/session";

/**
 * Asked before anything is sent, so nobody else sees even the outline of a loading page. Every page asks again itself,
 * and only the page knows the address to come back to after a login.
 */
export default async function SellerLayout({ children }: { children: ReactNode }) {
  if (await getSessionUser()) await requireSessionRole("SELLER");
  return children;
}

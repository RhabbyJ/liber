import type { ReactNode } from "react";
import { requireSessionRole } from "../../server/session";

/** Asked before anything is sent, so nobody else sees even the outline of a loading page. Every page asks again itself. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireSessionRole("ADMIN", "/admin");
  return children;
}

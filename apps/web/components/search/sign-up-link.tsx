"use client";

import { useState, type ReactNode } from "react";
import { PanelLink } from "../ui/panel-link";
import { signUpFor } from "./use-address";

/** Opens "Create account" over the search and leads back to it. The address changes with every filter, so it loads ahead only for somebody who comes near. */
export function SignUpLink({ children, className, href, role }: {
  children: ReactNode;
  className: string;
  /** The page's own address. */
  href: string;
  role: "buyer" | "seller";
}) {
  const to = signUpFor(role, href);
  const [nearAt, setNearAt] = useState("");
  const near = () => setNearAt(to);
  return <PanelLink className={className} href={to} onFocus={near} onPointerEnter={near} prefetch={nearAt === to}>{children}</PanelLink>;
}

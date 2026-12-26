"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useInOverlay } from "../ui/overlay";
import { panelOf } from "../ui/panel";

/**
 * From one sign-in page to another. Links to /login and /signup open a dialog over the page they stand on, see
 * app/@overlay. In that dialog they change what it shows, so one step back closes it. On a page of its own they load the
 * next page instead, because there is nothing to go back to. The other pages never open in the dialog.
 */
export function AuthLink({ children, className = "link", href }: { children: ReactNode; className?: string; href: string }) {
  const inDialog = useInOverlay();
  return inDialog === (panelOf(href) !== undefined)
    ? <Link className={className} href={href} replace={inDialog}>{children}</Link>
    : <a className={className} href={href}>{children}</a>;
}

"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { stepTo } from "../../lib/history-step";
import { panelOf } from "./panel";

/**
 * A link that leads back to the list or page this one was opened from. Where the browser came from there it is a step Back, so
 * the list is as it was: its part, how much of it was shown, and where one was. Otherwise it is a link like any other.
 */
export function BackLink({ children, className = "back-link", href }: { children: ReactNode; className?: string; href: string }) {
  function onClick(event: MouseEvent) {
    if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = stepTo(href);
    if (!step) return;
    event.preventDefault();
    window.navigation.traverseTo(step).finished?.catch(() => undefined);
  }
  // The router would open a buyer over the very page somebody is leaving.
  if (panelOf(href)) return <a className={className} href={href} onClick={onClick}>{children}</a>;
  return <Link className={className} href={href} onClick={onClick}>{children}</Link>;
}

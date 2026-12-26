"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ComponentProps } from "react";
import { loadAhead, openOver, panelOf, useIsOpening } from "./panel";

/**
 * A link that leads, or can lead, to a page that opens over this one. Its panel is there with the press, however slow the
 * line is. Until the page itself is there the link says `data-opening`, for a card that stays pressed meanwhile.
 * `prefetch` loads the page itself ahead, too: only for the one that somebody is about to open.
 */
export function PanelLink({ href, prefetch, ...link }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate" | "replace" | "scroll"> & { href: string }) {
  const router = useRouter();
  const isOpening = useIsOpening(href);
  const panel = panelOf(href);
  useEffect(() => (panel ? loadAhead(panel, () => router.prefetch(href)) : undefined), [href, panel, router]);
  if (!panel) return <Link {...link} href={href} prefetch={prefetch} />;
  return (
    <Link
      {...link}
      data-opening={isOpening ? "" : undefined}
      href={href}
      onNavigate={(event) => { if (openOver(href)) event.preventDefault(); }}
      prefetch={prefetch ?? false}
      scroll={false}
    />
  );
}

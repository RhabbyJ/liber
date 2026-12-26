"use client";

import { DetailBar, useInOverlay } from "../ui/overlay";

/** Over another page one goes back to that, whatever it was; the page on its own leads to the buyer. */
export function ComposeBar({ buyerProfileId, name }: { buyerProfileId?: string; name?: string }) {
  const inOverlay = useInOverlay();
  if (inOverlay) return <DetailBar back={{ href: "/", label: "Back" }} />;
  return <DetailBar back={buyerProfileId && name ? { href: `/buyers/${buyerProfileId}`, label: name } : { href: "/", label: "Map" }} />;
}

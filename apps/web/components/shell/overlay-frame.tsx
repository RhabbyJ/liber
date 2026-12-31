"use client";

import { useRouter, useSelectedLayoutSegments } from "next/navigation";
import { createContext, useContext, useLayoutEffect, useState, useTransition, type ReactNode } from "react";
import { AuthLoading } from "../auth/auth-page";
import { LoginTitle } from "../auth/login-words";
import { BuyerSkeleton } from "../buyer/buyer-skeleton";
import { ComposeSkeleton } from "../invites/compose-skeleton";
import { Overlay } from "../ui/overlay";
import { nowComing, onOpenOver, panelOf, type Panel } from "../ui/panel";

/** How each page opens over another one, and what stands there until it has come. */
const PANELS: Record<Panel, { form?: boolean; label: string; skeleton: ReactNode }> = {
  buyers: { label: "Buyer", skeleton: <BuyerSkeleton /> },
  login: { form: true, label: "Log in or create an account", skeleton: <AuthLoading fields={["plain", "plain"]} lines={2} over title={<LoginTitle />} /> },
  seller: { label: "Invite", skeleton: <ComposeSkeleton /> },
  signup: { form: true, label: "Log in or create an account", skeleton: <AuthLoading fields={["hinted", "hinted", "plain", "hinted"]} lines={1} over title="Create account" /> },
};

const Waiting = createContext<ReactNode>(null);

/**
 * A page that opens over the one a person came from, the way a home opens over Zillow's map. The route itself shows the
 * same content as a full page after a reload.
 *
 * This is the layout of app/@overlay, so there is one panel for all of them. It opens with the press on a <PanelLink>, with
 * the skeleton of the page that is on its way, and stays while one page in it gives way to another: with nothing over it in
 * between, the list below would take itself for the page in front and read itself again (see lib/fresh-page.ts).
 */
export function OverlayFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [isComing, startTransition] = useTransition();
  useLayoutEffect(() => onOpenOver((to) => {
    setAddress(to);
    startTransition(() => router.push(to, { scroll: false }));
  }), [router]);
  useLayoutEffect(() => { nowComing(isComing ? address : null); }, [address, isComing]);

  const here = useSelectedLayoutSegments().find((segment) => segment.startsWith("(.)"))?.slice(3) as Panel | undefined;
  const panel = here ?? (isComing ? panelOf(address) : undefined);
  if (!panel) return children;
  const { skeleton, ...look } = PANELS[panel];
  return <Waiting value={skeleton}><Overlay {...look} ahead={here ? null : address}>{here ? children : skeleton}</Overlay></Waiting>;
}

/** Its loading.tsx: the same skeleton while the page is read, and nothing where no panel opens. */
export const OverlayWaiting = () => useContext(Waiting);

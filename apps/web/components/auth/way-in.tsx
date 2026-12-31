"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { withNext } from "../../lib/login-link";
import { PanelLink } from "../ui/panel-link";

/** At the end of a guest's top bar. Both open over the page and lead back to it, with what was searched for. */
export function WayIn() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = `${pathname}${search ? `?${search}` : ""}`;
  // From the plain map and the page that explains LiberDoor they lead to one's own start instead.
  const next = here === "/" || pathname === "/how-it-works" ? "" : here;
  // With a way back their address changes with every filter, so then they load ahead only for somebody who comes near them.
  const [nearAt, setNearAt] = useState("");
  const near = () => setNearAt(here);
  const ahead = !next || nearAt === here;
  return (
    <div className="shell-actions" onFocus={near} onPointerEnter={near}>
      <PanelLink className="shell-link" href={withNext("/login", next)} prefetch={ahead}>Log in</PanelLink>
      <PanelLink className="button" href={withNext("/signup", next)} prefetch={ahead}>Get started</PanelLink>
    </div>
  );
}

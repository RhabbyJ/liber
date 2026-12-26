"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { number } from "../../lib/format";
import { extendTrail, followTrail, readTrail, type Trail } from "../../lib/search-trail";
import { Icon } from "../icon";
import { somethingFloats } from "../ui/float";
import { DetailBar, useInOverlay, useOwnAddress } from "../ui/overlay";
import { openOver } from "../ui/panel";
import styles from "./buyer-bar.module.css";
import { isList, leadsBack } from "./steps";
import { titleOf } from "./words";

type Way = "next" | "previous";

/** The arrow pressed last. The one on the next buyer's page takes the focus over, so it can be pressed again. */
let pressed: Way | null = null;
/** The buyers somebody is on the way through, the last one being where to: a press before that page is there leads one further. */
let route: string[] = [];
let bars = 0;
const headFor = (id: string) => { route = [...route, id]; };

/** What lies behind this buyer is done with, what lies ahead of them is not. Whoever is not on the route was opened otherwise. */
function arrive(id: string) {
  const at = route.indexOf(id);
  route = at < 0 ? [] : route.slice(at);
  bars += 1;
  return () => {
    bars -= 1;
    // The next buyer's bar comes in the same moment. Without one the panel was closed.
    queueMicrotask(() => { if (!bars) route = []; });
  };
}

/**
 * The bar on top of a buyer: back to the list they were opened from, and through that list one by one, also with the
 * arrow keys. The skeleton shows it too, so nobody has to wait for a page they want to leave. Without anything to press
 * beside them the arrows keep their place, so that the next press meets them.
 */
export function BuyerBar({ children, id: known }: { children?: ReactNode; id?: string }) {
  const { pathname } = useOwnAddress();
  const id = known ?? decodeURIComponent(pathname.split("/")[2] ?? "");
  const inOverlay = useInOverlay();
  const trail = useTrail(id, inOverlay);
  // With the page and not a moment later: the next key can come right after it.
  useLayoutEffect(() => arrive(id), [id]);
  return (
    <DetailBar
      actions={<>{trail && trail.total > 1 ? <Pager {...trail} about={titleOf(id)} /> : null}{children ?? <span className={styles.room} />}</>}
      back={{ href: trail?.href ?? "/", label: trail?.label ?? (inOverlay ? "Back" : "Map") }}
    />
  );
}

/** `about`: the heading that says who is here now. */
function Pager({ about, ...trail }: Trail & { about: string }) {
  const { href: list, next, position, previous, total } = trail;
  const router = useRouter();
  const inOverlay = useInOverlay();
  const { ahead, search } = useOwnAddress();
  const home = search.get("home");
  const ref = useRef<HTMLDivElement>(null);
  const addressOf = (id: string) => `/buyers/${id}${home ? `?home=${encodeURIComponent(home)}` : ""}`;

  /** The next buyer takes the place of this one, so Back still leads to where the first one was opened. */
  function go(direction: Way) {
    const last = route.at(-1);
    const to = (last ? trailOf(last, inOverlay) : trail)?.[direction];
    if (!to) return;
    headFor(to);
    followTrail(list);
    // Nobody has arrived at this one yet, so the page to come back to is still the list.
    if (ahead) openOver(addressOf(to));
    else if (inOverlay) router.replace(addressOf(to), { scroll: false });
    else location.replace(addressOf(to));
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const direction = event.key === "ArrowLeft" ? "previous" : event.key === "ArrowRight" ? "next" : null;
    // A key that is held down is one step: every buyer on the way would count as opened.
    if (!direction || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Fields, lists and sliders use these keys themselves, and an open menu or question has them to itself.
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable], [role='menu'], [role='slider']")) return;
    const front = [...document.querySelectorAll("dialog[open]")].at(-1);
    if ((front && !front.contains(ref.current)) || somethingFloats()) return;
    event.preventDefault();
    go(direction);
  });
  // Also with the page: until then the arrows of the buyer before would get the key, and they are gone.
  useLayoutEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className={styles.pager} ref={ref}>
      <Step about={about} href={previous && addressOf(previous)} onGo={go} way="previous" />
      <span className="meta">{number(position)} of {number(total)}</span>
      <Step about={about} href={next && addressOf(next)} onGo={go} way="next" />
    </div>
  );
}

function Step({ about, href, onGo, way }: { about: string; href: string | null; onGo: (way: Way) => void; way: Way }) {
  const inOverlay = useInOverlay();
  const icon = <Icon name={way === "next" ? "chevron-right" : "chevron-left"} size={20} />;
  const label = way === "next" ? "Next buyer" : "Previous buyer";
  if (!href) return <span aria-hidden="true" className="icon-button" data-off="">{icon}</span>;
  const link = {
    // On the next buyer's page this arrow has the focus, so it is the one that can say who that is.
    "aria-describedby": about,
    "aria-label": label,
    className: "icon-button",
    // Every buyer brings arrows of their own, and somebody in a hurry presses them several times.
    "data-again": "",
    href,
    onBlur: () => { pressed = null; },
    onClick: (event: MouseEvent) => {
      // In a tab of its own.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      pressed = way;
      onGo(way);
    },
    ref: (node: HTMLAnchorElement | null) => { if (node && pressed === way) node.focus({ preventScroll: true }); },
    title: `${label} (${way === "next" ? "right" : "left"} arrow key)`,
  };
  return inOverlay ? <Link {...link} prefetch scroll={false}>{icon}</Link> : <a {...link}>{icon}</a>;
}

/**
 * The list this buyer was opened from. Over another page the way back is the browser's Back, and no list may promise
 * another place.
 */
const trailOf = (id: string, inOverlay: boolean) => readTrail(id, inOverlay ? (href) => leadsBack(id, href) : isList);

const never = () => () => {};

/** That list in the browser. Near the end of what was read of it, the next page follows. */
function useTrail(id: string, inOverlay: boolean) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const [longer, setLonger] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `longer`: more of the list is there
  const trail = useMemo(() => (inBrowser ? trailOf(id, inOverlay) : null), [id, inBrowser, inOverlay, longer]);
  const { href, missing } = trail ?? {};
  useEffect(() => {
    if (!href || !missing) return;
    let here = true;
    void extendTrail(href, missing).then((found) => { if (found && here) setLonger((count) => count + 1); });
    return () => { here = false; };
  }, [href, id, missing]);
  return trail;
}

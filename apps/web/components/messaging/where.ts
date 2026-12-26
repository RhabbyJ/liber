import { usePathname } from "next/navigation";
import { useState, type MouseEvent } from "react";

// Going from one chat to another only changes the address: everything it shows is in this browser already, or comes from
// the snapshot route. So there is no page to wait for, and the list beside it stays as it is.

const HOME = "/messages";
export const hrefTo = (id: string) => `${HOME}/${id}`;

/** The chat the address names. While a profile lies over the messages, the address is its own, and the chat under it stays. */
export function useOpenId(): string | undefined {
  const path = usePathname();
  const [under, setUnder] = useState(path);
  if (path !== under && path.startsWith(HOME)) setUnder(path);
  return under.match(/^\/messages\/([^/]+)/)?.[1];
}

export function goTo(id: string) {
  if (window.location.pathname === hrefTo(id)) return;
  window.history.pushState({ fromList: window.location.pathname === HOME ? performance.timeOrigin : undefined }, "", hrefTo(id));
}

/**
 * Back to the list. One step back when it is there, so that the back button of a phone agrees. Otherwise the list takes
 * the place of the chat: after a reload a step back would load the page again, and `timeOrigin` tells the two apart.
 */
export function goToList() {
  if ((window.history.state as { fromList?: number } | null)?.fromList === performance.timeOrigin) window.history.back();
  else window.history.replaceState(null, "", HOME);
}

/** For a link that should do the above. Opening it in a new tab still works as always. */
export function instead(go: () => void) {
  return (event: { preventDefault: () => void } | MouseEvent) => {
    event.preventDefault();
    go();
  };
}

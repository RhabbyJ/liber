import { useOffline } from "next/offline";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Whether the browser has a network at all. It can have one and still not reach LiberDoor. */
export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

/**
 * Whether LiberDoor has been out of reach for a moment already. Most interruptions are over before anybody notices them.
 * `isAway` is what a page knows from requests of its own, which Next.js does not see.
 */
export function useDisconnected(isAway = false) {
  // Next.js notices when LiberDoor cannot be reached, but changes its mind on every try. The browser knows whether there is a network.
  const isOnline = useOnline();
  const isUnreachable = useOffline();
  const isOffline = isAway || !isOnline || isUnreachable;
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    if (!isOffline) return;
    const timer = setTimeout(() => setLong(true), 1_500);
    return () => { clearTimeout(timer); setLong(false); };
  }, [isOffline]);
  return isLong;
}

function subscribe(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

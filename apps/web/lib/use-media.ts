import { useCallback, useSyncExternalStore } from "react";

/** Whether the window is like this, "(max-width: 639px)" for example. The server cannot know, so it says `onServer`. */
export function useMedia(query: string, onServer = false) {
  const subscribe = useCallback((listener: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => onServer);
}

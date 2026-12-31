import { useCallback, useSyncExternalStore } from "react";

/** Whether the window is like this, "(max-width: 639px)" for example. The server cannot know, and says no. */
export function useMedia(query: string) {
  const subscribe = useCallback((listener: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

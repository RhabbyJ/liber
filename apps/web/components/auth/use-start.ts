import { useEffect, useSyncExternalStore, type RefObject } from "react";

/**
 * Where the cursor starts. The attribute is for a dialog that opens together with the field, the effect for a field that
 * comes later or stands on a page: `<input data-focus={useStart(input, starts)} ref={input} />`. Whoever is somewhere in
 * the form already stays there.
 */
export function useStart(input: RefObject<HTMLInputElement | null>, starts: boolean) {
  useEffect(() => {
    if (starts && !input.current?.form?.contains(document.activeElement)) input.current?.focus();
  }, [input, starts]);
  return starts ? "" : undefined;
}

const never = () => () => {};

/** For a form that opens by itself: on a phone the keyboard would hide half of it before anybody has seen it. */
export const useMouse = () => useSyncExternalStore(never, () => window.matchMedia("(pointer: fine)").matches, () => false);

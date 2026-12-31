import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Milliseconds. A little longer than the motions that end in "-out", see `.leaving` in ui.css. */
const OVER = 300;

type Options = {
  /** It stays in its own box instead of lying over everything. Its own styles move it then: `[data-leaving]`. */
  inPlace?: boolean;
  /** Whoever swipes back has seen it go already. */
  unless?: () => boolean;
};

/**
 * Lets something leave as softly as it came. React takes it off the page at once, and that is right: the keyboard is back
 * where it was, and Back, the next press and the next dialog find a page without it. What stays for a moment is only its
 * picture, which nobody can press, reach or hear. With popovers missing (see float.ts), or less motion wanted, it is simply gone.
 */
export function useSoftLeave(ref: RefObject<HTMLElement | null>, { inPlace = false, unless }: Options = {}) {
  useLayoutEffect(() => {
    const element = ref.current!;
    return () => {
      if (unless?.()) return;
      const show = pictureOf(element, inPlace);
      // A moment later, because it is still there now. React also runs this to try it out, and then it stays there.
      queueMicrotask(() => { if (!element.isConnected) show(element); });
    };
  }, [inPlace, ref, unless]);
}

/** For what Back closes: phones on which somebody swipes back show the page below before we hear of it. */
export function useSwipedAway() {
  const swiped = useRef(false);
  useEffect(() => {
    const note = ({ hasUAVisualTransition }: PopStateEvent) => { swiped.current = hasUAVisualTransition; };
    window.addEventListener("popstate", note);
    return () => window.removeEventListener("popstate", note);
  }, []);
  return useCallback(() => swiped.current, []);
}

/** For the panel of a menu, which stays on the page and is only hidden: what leaves is a copy. */
export function leaveCopy(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const name of ["hidden", "id", "popover", "role", "aria-label"]) copy.removeAttribute(name);
  pictureOf(element, false)(copy);
}

/** Notes where it stands and how far it was scrolled. The answer shows the picture there. */
function pictureOf(element: HTMLElement, inPlace: boolean) {
  const [place, box] = [element.parentElement, element.getBoundingClientRect()];
  if (!place || !box.width || typeof element.showPopover !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const partsOf = (whole: HTMLElement) => [whole, ...whole.querySelectorAll("*")];
  const scrolled = partsOf(element).flatMap(({ scrollLeft, scrollTop }, index) => (scrollLeft || scrollTop ? [{ index, left: scrollLeft, top: scrollTop }] : []));

  return (picture: HTMLElement) => {
    if (!place.isConnected) return;
    // Two groups of radios with one name would take each other's choice away.
    for (const field of picture.querySelectorAll("[name]")) field.removeAttribute("name");
    picture.querySelector(":scope > .toasts")?.remove();
    picture.dataset.leaving = "";
    let shown = picture;
    if (!inPlace) {
      shown = document.createElement("div");
      shown.className = "leaving";
      shown.popover = "manual";
      Object.assign(picture.style, {
        height: `${box.height}px`, inset: "auto", left: `${box.left}px`, margin: "0", maxHeight: "none", maxWidth: "none", position: "fixed", top: `${box.top}px`,
        translate: "none", width: `${box.width}px`,
      });
      shown.append(picture);
    }
    shown.inert = true;
    shown.ariaHidden = "true";
    place.append(shown);
    if (!inPlace) shown.showPopover();
    const parts = partsOf(picture);
    for (const { index, left, top } of scrolled) parts[index]?.scrollTo({ behavior: "instant", left, top });
    setTimeout(() => shown.remove(), OVER);
  };
}

import { useEffect, useLayoutEffect, type RefObject } from "react";

/** The least room above and below a dialog. */
const EDGE = 24;

/**
 * The keyboard of a phone lies over the page, and the page slides up behind it. This keeps a part in what is still visible:
 * while the keyboard is there it has `data-keyboard`, and `--visible-top` and `--visible-height` say what is left.
 */
export function useKeyboard(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      const box = ref.current;
      if (!box) return;
      const covered = view.scale === 1 && window.innerHeight - view.height > 120;
      const isNew = covered !== "keyboard" in box.dataset;
      box.toggleAttribute("data-keyboard", covered);
      box.style.setProperty("--visible-height", `${view.height}px`);
      box.style.setProperty("--visible-top", `${view.offsetTop}px`);
      // The part has become smaller, and what somebody types in may lie below its edge now.
      if (covered && isNew && box.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: "nearest" });
    };
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, [ref]);
}

/**
 * A dialog opens in the middle of the window. From then on its top edge stays where it is: a mistake that is said in it makes
 * it longer at the bottom, and what somebody reads or is about to press does not jump. It goes up only for want of room.
 * On phones it is a sheet and stands at the bottom, whatever this says.
 */
export function useStillTop(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const dialog = ref.current!;
    let top: number | null = null;
    const place = () => {
      const room = document.documentElement.clientHeight - dialog.offsetHeight;
      top = Math.min(top ?? room / 2, room - Math.min(EDGE, room / 2));
      dialog.style.setProperty("--dialog-top", `${Math.round(top)}px`);
    };
    const anew = () => { top = null; place(); };
    place();
    const grows = new ResizeObserver(place);
    grows.observe(dialog);
    window.addEventListener("resize", anew);
    return () => {
      grows.disconnect();
      window.removeEventListener("resize", anew);
    };
  }, [ref]);
}

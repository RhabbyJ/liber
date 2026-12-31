import { useRef, type KeyboardEvent, type PointerEvent, type RefObject, type SyntheticEvent } from "react";

declare global {
  interface Window {
    /** Newer than the browser types of this project. It hears Escape and, on Android, the Back key. */
    CloseWatcher?: new () => EventTarget & { destroy(): void };
  }
}

/** Back on Android and Escape for something that is no <dialog>, where the browser tells of them. Answers how to stop listening, or nothing. */
export function onWayOut(close: () => void) {
  if (!window.CloseWatcher) return;
  const watcher = new window.CloseWatcher();
  watcher.addEventListener("close", close);
  return () => watcher.destroy();
}

/**
 * Whether a form in here is being sent. What it stands in stays open until it is clear how that went: whoever could go back
 * to a letter would write on while it goes out. After ten seconds (`data-slow`) nobody has to wait any more, and the answer
 * comes as a message.
 */
export const isHeld = (element: HTMLElement | null) => element?.querySelector("form[aria-busy=true]:not([data-slow])") != null;

/**
 * How people leave a <dialog>: Escape, Back on Android, and a press that both starts and ends beside it, so that
 * selecting text can end outside. `close` may refuse, see isHeld().
 *
 * Browsers do not wait for that: they close a dialog on the second Escape or Back, whatever the page says. So the key is
 * answered here before the browser does it, and a dialog the browser has closed opens again and is asked like any other.
 */
export function useWayOut(ref: RefObject<HTMLDialogElement | null>, close: () => void, isLeaving: () => boolean = () => false) {
  const pressedOutside = useRef(false);
  /** Events of a dialog that was opened from inside this one pass through here as well. */
  const isOwn = (event: SyntheticEvent) => event.target === ref.current;
  return {
    onCancel(event: SyntheticEvent) {
      if (!isOwn(event)) return;
      event.preventDefault();
      close();
    },
    onClick(event: SyntheticEvent) { if (pressedOutside.current && isOwn(event)) close(); },
    onClose(event: SyntheticEvent) {
      if (!isOwn(event) || ref.current!.open || isLeaving()) return;
      ref.current!.showModal();
      close();
    },
    onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      const { target } = event;
      if (!(target instanceof Element) || target.closest("dialog") !== ref.current) return;
      // Here the browser empties the field first.
      if (target instanceof HTMLInputElement && target.type === "search" && target.value) return;
      event.preventDefault();
      close();
    },
    onPointerDown(event: PointerEvent) { pressedOutside.current = isOwn(event); },
  };
}

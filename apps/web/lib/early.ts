type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** What stood in a box last: text, a tick, or which one of a list. */
type Stood = boolean | number | string;
type Press = { at: number; x: number; y: number };

export type Early = {
  /** Does it all again, as far as React is there. Known once the first scripts are. */
  again?: () => void;
  /** In the order in which it was done. */
  done: Map<Box | HTMLButtonElement, Press | { stood: Stood }>;
  /** Whether React answers for this part of the page. Asking makes it take that part over at once, if it can. */
  isThere: (element: Element) => boolean;
  /** Something new was noted. */
  later?: () => void;
};

declare global {
  interface Window { early?: Early }
}

/**
 * A page can be seen and used before its scripts are there, on a slow phone for some seconds. What somebody types, ticks or
 * presses in that time counts: this notes it, and doEarlyAgain() does it again once React has taken over that part of the
 * page. It stands as text at the very top of every page (app/layout.tsx), so it must know nothing but the browser.
 */
export function noteEarly() {
  const heard = new WeakMap<Element, boolean>();
  const isMarked = (one: Node) => Object.keys(one).some((key) => key.startsWith("__react"));
  const early: Early = {
    done: new Map(),
    isThere(element) {
      if (heard.get(element)) return true;
      // React marks the page when it begins, and later every part it works on. Asking a second time before that only costs time.
      if (!isMarked(document) || (heard.has(element) && !isMarked(element))) return false;
      heard.set(element, false);
      // An event that nobody listens to. React stops it on its way when it cannot answer for this part yet.
      const hear = () => heard.set(element, true);
      element.addEventListener("auxclick", hear);
      element.dispatchEvent(new Event("auxclick", { bubbles: true }));
      element.removeEventListener("auxclick", hear);
      return heard.get(element)!;
    },
  };
  window.early = early;

  const note = (box: Box, stood: Stood) => {
    // Of choices that exclude each other only the last one counts.
    const isRival = ({ form, name, type }: Box | HTMLButtonElement) => type === "radio" && form === box.form && name === box.name;
    if (box.type === "radio") for (const other of early.done.keys()) if (isRival(other)) early.done.delete(other);
    // When React takes over a box, it takes what stands in it for what has always stood there. So it only notices this
    // change when it was there before. A list or a file always counts.
    const wasThere = "_valueTracker" in box || "options" in box || box.type === "file";
    if (wasThere && early.isThere(box)) { early.done.delete(box); return; }
    early.done.set(box, { stood });
    early.later?.();
  };
  const isTick = ({ type }: Box) => type === "checkbox" || type === "radio";

  /** Whoever goes on after a press that did nothing takes it back. It would send half a sentence now. */
  const goOn = ({ form }: Box) => {
    if (form) for (const one of early.done.keys()) if (one.type === "submit" && one.form === form) early.done.delete(one);
  };

  addEventListener("input", ({ isTrusted, target }) => {
    const box = target as Box;
    if (isTick(box)) return;
    if (isTrusted) goOn(box);
    note(box, "options" in box ? box.selectedIndex : box.value);
  }, true);
  // A tick is a click first and a change later. Done again by a script, only its click says so (isTrusted).
  addEventListener("click", ({ clientX: x, clientY: y, isTrusted, target }) => {
    const box = target as HTMLInputElement;
    if (isTick(box)) {
      if (isTrusted) goOn(box);
      note(box, box.checked);
      // The second half of a double click is taken back once everybody has heard of it (second-click.ts).
      setTimeout(() => { const noted = early.done.get(box); if (noted && "stood" in noted) noted.stood = box.checked; });
    }
    const button = box.closest("button");
    if (!button) return;
    // This press is the one that counts. What was typed comes before it, also when React hears it by itself.
    early.done.delete(button);
    if (isTrusted && early.done.size) early.again?.();
    // A form that has a method is sent by the browser itself.
    if ((button.type === "submit" && button.form?.method !== "dialog") || early.isThere(button)) return;
    early.done.set(button, { at: performance.now(), x, y });
    early.later?.();
  }, true);
  // Before the next letter: React may have put back what it knows, and the letter would stand behind that.
  addEventListener("keydown", () => { if (early.done.size) early.again?.(); }, true);
}

/** So many milliseconds a press waits for its button. Later nobody expects it any more. */
const PRESSED = 10_000;
/** So long the rest of the page may take after its first scripts. */
const TYPED = 60_000;

/** From now on everything that was noted is done again, and forgotten. */
export function doEarlyAgain(early: Early) {
  const start = performance.now();
  /** Boxes with words in them that have not been left yet. */
  const filled = new Set<Element>();
  let isWaiting = false;

  const wait = (pause: number) => {
    if (!isWaiting) setTimeout(() => { isWaiting = false; early.again!(); }, pause);
    isWaiting = true;
  };
  early.later = () => wait(0);
  early.again = () => {
    let isBlocked = false;
    for (const [element, done] of early.done) {
      const isTyped = "stood" in done;
      const isLate = isTyped ? performance.now() - start > TYPED : performance.now() - done.at > PRESSED;
      const isThere = element.isConnected && early.isThere(element);
      // Nothing is pressed before what came earlier: a message is typed first and sent then.
      if (element.isConnected && !isLate && (!isThere || (isBlocked && !isTyped))) { isBlocked = true; continue; }
      if (!isTyped && filled.size) break;
      early.done.delete(element);
      if (isThere && isTyped && fillAgain(element as Box, done.stood)) filled.add(element);
      if (isThere && !isTyped && !isLate) pressAgain(element, done);
      // React draws in between, as it does between two presses. Otherwise "Continue" would not know of the answer yet.
      queueMicrotask(early.again!);
      return;
    }
    if (filled.size) {
      // They have gone on. Of two prices both are there before the first is left, or they would change places.
      for (const box of filled) if (document.activeElement !== box) box.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.activeElement }));
      filled.clear();
      queueMicrotask(early.again!);
      return;
    }
    // Each question makes React draw the whole part, and that is lost as long as one of its scripts is missing.
    if (isBlocked) wait(200);
  };
  queueMicrotask(early.again);
}

function pressAgain(button: Element, { x, y }: Press) {
  const press = { bubbles: true, cancelable: true, clientX: x, clientY: y };
  // The whole press, so that one more right after it counts as the second half of a double click (second-click.ts).
  for (const type of ["pointerdown", "pointerup"]) button.dispatchEvent(new PointerEvent(type, { ...press, isPrimary: true }));
  button.dispatchEvent(new MouseEvent("click", { ...press, detail: 1 }));
}

/** Whether words stand in it now, which it has not been left with yet. */
function fillAgain(box: Box, stood: Stood) {
  // Not a box of React's, which notes what stands in it: an extension of the browser has put it there, or it is no box at all
  // and only tells its form that something has changed. Saying so again would be noted again, without end.
  if (!("_valueTracker" in box || "options" in box)) return;
  const say = (type: string) => box.dispatchEvent(new Event(type, { bubbles: true }));
  if (typeof stood === "boolean") {
    const tick = box as HTMLInputElement;
    if (stood === tick.defaultChecked) return; // pressed twice
    tick.checked = !stood;
    tick.click();
    return;
  }
  if (typeof stood === "number") {
    (box as HTMLSelectElement).selectedIndex = stood;
    say("input");
    say("change");
    return;
  }
  if (box.type === "file") { say("input"); say("change"); return; }
  if (box.value !== stood) Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")!.set!.call(box, stood);
  // React only listens to what is different from what it noted. The text itself is left alone: the keyboard of a phone may
  // still be in the middle of a word.
  (box as { _valueTracker?: { setValue: (value: string) => void } })._valueTracker?.setValue((box as HTMLInputElement).defaultValue);
  say("input");
  return true;
}

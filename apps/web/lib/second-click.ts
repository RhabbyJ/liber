/** Milliseconds between the two halves of a double click, as Windows counts them. */
const QUICK = 500;
/** Pixels that a hand moves in between. */
const NEAR = 24;
/** What a press is meant for, whatever stands inside it. A press beside a dialog is one on the dialog itself. */
const CONTROLS = "a, button, dialog, input, label, select, summary, textarea, [role=option]";
/** The second half would take back what the first one did. */
const TOGGLES = "button[aria-expanded], button[aria-pressed], summary, [role=switch], [type=checkbox]";

type Press = { at: number; on: Element | null; x: number; y: number };

function meant(target: EventTarget | null) {
  const element = target as Element | null;
  const control = element?.closest?.(CONTROLS) ?? element;
  // A label stands for the box it belongs to.
  return (control as HTMLLabelElement | null)?.control ?? control;
}

/**
 * Many people double-click everything, and then the second half is not meant for anything. Often it falls on what the first
 * one has brought there: "Submit" in a dialog, the next question, the next row of a list, or the place beside a menu, which
 * closes it. It counts only where the same button can be pressed again and again ("next photo"), and never for a switch.
 * Something that is there anew after every press says so with `data-again`.
 */
export function leaveOutSecondHalves({ addEventListener }: Pick<Window, "addEventListener">) {
  let before: Press | null = null;
  let now: Press | null = null;
  let isNew = false;
  let isLeftOut = false;

  function isSecondHalf(clicks: number) {
    if (!before || !now) return false;
    // The browser counts the clicks of a mouse the way this computer is set. Each tap of a finger is a first one to it.
    return clicks > 1 || (now.at - before.at < QUICK && Math.hypot(now.x - before.x, now.y - before.y) < NEAR);
  }
  function hasOwnMeaning(first: Element | null, second: Element | null) {
    if (first === second) return !second?.matches?.(TOGGLES);
    return Boolean(first?.matches?.("[data-again]") && second?.matches?.("[data-again]"));
  }

  addEventListener("pointerdown", ({ button, clientX, clientY, isPrimary, isTrusted, target, timeStamp }) => {
    if (button !== 0 || !isPrimary) return;
    // Done again by a script (early.ts), it is the first one that anybody hears.
    before = isTrusted ? now : null;
    now = { at: timeStamp, on: meant(target), x: clientX, y: clientY };
    isNew = true;
  }, true);
  for (const type of ["click", "dblclick"] as const) {
    addEventListener(type, (event) => {
      // Every press is judged once. A label sends a second click to its box, and the keyboard clicks without a press.
      if (type === "click") {
        isLeftOut = isNew && event.detail > 0 && isSecondHalf(event.detail) && !hasOwnMeaning(before!.on, now!.on);
        isNew = false;
      }
      if (!isLeftOut) return;
      // A third press at once still belongs to the first one.
      now!.on = before!.on;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
}

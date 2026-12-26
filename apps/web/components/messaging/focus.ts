/** A finger instead of a mouse. A field that gets the focus there opens the keyboard, so nothing gets it by itself. */
export const touch = () => window.matchMedia("(hover: none) and (pointer: coarse)").matches;

/** Somebody is typing somewhere, or a dialog is open. Then nothing else takes the focus. */
export const isBusy = () => Boolean(document.activeElement?.closest("input, textarea") ?? document.querySelector("dialog[open]"));

/**
 * What was pressed is often gone afterwards, and the focus with it. A keyboard goes on in the box to write in, as in
 * every messenger, or at the top of the chat where there is none.
 */
export function keepFocus() {
  requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return;
    const find = (what: string) => document.querySelector<HTMLElement>(what);
    const next = find("dialog[open] button") ?? (touch() ? null : find("[data-chat] textarea")) ?? find("[data-chat] h1");
    next?.focus({ preventScroll: true });
  });
}

/** For a menu in a row that may be about to go: the keyboard then goes on at the row beside it. */
export function leaveRow() {
  const row = document.activeElement?.closest("li");
  const beside = row?.nextElementSibling ?? row?.previousElementSibling;
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) beside?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
  });
}

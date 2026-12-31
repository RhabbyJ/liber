import type { KeyboardEvent } from "react";

/**
 * Enter goes on to the next box that is still empty, and sends the form when there is none. On a phone the key says which
 * of the two it does (`enterKeyHint`), and does the same.
 */
export function onEnter(event: KeyboardEvent<HTMLFormElement>) {
  const { currentTarget: form, key, nativeEvent, target } = event;
  if (key !== "Enter" || nativeEvent.isComposing) return;
  const boxes = Array.from(form.querySelectorAll<HTMLInputElement>("input:not([hidden], [type=hidden], [type=radio])"));
  const at = boxes.indexOf(target as HTMLInputElement);
  const next = at < 0 ? undefined : boxes.slice(at + 1).find(({ value }) => !value);
  if (!next) return;
  event.preventDefault();
  next.focus();
}

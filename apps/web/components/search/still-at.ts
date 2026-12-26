/** Whether the keyboard is still in here, or nowhere. Otherwise somebody has gone on to something else, and keeps it. */
export function isStillAt(place: HTMLElement | null) {
  const at = document.activeElement;
  return !at || at === document.body || Boolean(place?.contains(at));
}

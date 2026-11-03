/** Moves through a photo set by `delta`, wrapping at both ends. */
export function stepPhotoIndex(index: number, count: number, delta: number) {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}

/** A horizontal swipe of at least `threshold` pixels: left shows the next photo, right the previous. */
export function swipeStep(deltaX: number, threshold = 40): -1 | 0 | 1 {
  if (Math.abs(deltaX) < threshold) return 0;
  return deltaX < 0 ? 1 : -1;
}

/** Accessible name for a photo, falling back to its position when the seller gave no description. */
export function photoLabel(title: string, index: number, count: number, alt?: string) {
  return alt?.trim() || `${title}, photo ${index + 1} of ${count}`;
}

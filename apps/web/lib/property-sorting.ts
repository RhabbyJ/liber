/** One place of a grid, on the page and not on the screen, so scrolling meanwhile changes nothing. */
export type Cell = { height: number; width: number; x: number; y: number };

/** The list with the item at `from` moved to `to`. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const list = [...items];
  const [item] = list.splice(from, 1);
  if (item !== undefined) list.splice(to, 0, item);
  return list;
}

/** The place whose middle is nearest to this point. */
export function nearestCell(cells: readonly Cell[], x: number, y: number) {
  let best = 0;
  let least = Infinity;
  for (const [index, cell] of cells.entries()) {
    const distance = Math.hypot(cell.x + cell.width / 2 - x, cell.y + cell.height / 2 - y);
    if (distance < least) [best, least] = [index, distance];
  }
  return best;
}

/** Where the item at `index` stands while the one at `from` is held over `to`. */
export function placeOf(index: number, from: number, to: number) {
  if (index === from) return to;
  if (from < to) return index > from && index <= to ? index - 1 : index;
  return index >= to && index < from ? index + 1 : index;
}

/** Where a key leads: one place on or back, or to either end. */
export function stepFrom(index: number, key: string, count: number) {
  const next = { ArrowDown: index + 1, ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - 1, End: count - 1, Home: 0 }[key] ?? index;
  return Math.min(count - 1, Math.max(0, next));
}

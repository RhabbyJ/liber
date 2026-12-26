import type { SavedPhoto } from "./direct-upload";

/** What somebody does with the photos of a home. */
export type PhotoChange = { back: SavedPhoto[] } | { caption: string | null; id: string } | { gone: string[] } | { order: string[] };

export const inOrder = (photos: SavedPhoto[]) => [...photos].sort((a, b) => a.order - b.order);

/** Of the photos somebody has chosen, those that are not there yet, as many as there is room for. */
export function missing<T extends { id: string }>(chosen: readonly T[], { room, there }: { room: number; there: readonly string[] }) {
  const known = new Set(there);
  const fresh = chosen.filter(({ id }) => !known.has(id) && known.add(id));
  const most = Math.max(0, room);
  return { fresh: fresh.slice(0, most), here: chosen.length - fresh.length, tooMany: Math.max(0, fresh.length - most) };
}

/** Too small for any screen: it is stretched and looks blurred. */
export const isTiny = ({ height, width }: Pick<SavedPhoto, "height" | "width">) => height !== null && width !== null && Math.max(height, width) < 640;

/** What the list looks like as soon as somebody changes it, until the server's own answer is there. */
export function changed(photos: SavedPhoto[], change: PhotoChange): SavedPhoto[] {
  if ("gone" in change) return photos.filter(({ id }) => !change.gone.includes(id));
  if ("caption" in change) return photos.map((photo) => (photo.id === change.id ? { ...photo, caption: change.caption } : photo));
  if ("back" in change) return inOrder([...photos.filter(({ id }) => !change.back.some((photo) => photo.id === id)), ...change.back]);
  // One that this page did not know yet stays at the end, as on the server.
  const place = (id: string) => (change.order.includes(id) ? change.order.indexOf(id) : change.order.length);
  return [...photos].sort((a, b) => place(a.id) - place(b.id)).map((photo, order) => ({ ...photo, order }));
}

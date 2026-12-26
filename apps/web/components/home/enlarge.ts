/** How a picture stands in its frame: how large, and how far its middle lies from the frame's. */
export type View = { scale: number; x: number; y: number };
export type Size = { height: number; width: number };
/** Measured from the middle of the frame. */
export type Point = readonly [left: number, top: number];

export const WHOLE: View = { scale: 1, x: 0, y: 0 };
/** What a double press does. */
export const LARGE = 2.5;
const MOST = 4;

const between = (least: number, value: number, most: number) => Math.min(Math.max(value, least), most);

/** Larger or smaller around a point, which stays where it is. */
export function scaled(view: View, by: number, [left, top]: Point): View {
  const scale = between(1, view.scale * by, MOST);
  const change = scale / view.scale;
  return { scale, x: left - (left - view.x) * change, y: top - (top - view.y) * change };
}

/** No edge of a large picture comes further in than the edge of its frame. Where it is smaller than that, it stays in the middle. */
export function held({ scale, x, y }: View, frame: Size, picture: Size): View {
  const room = (whole: number, visible: number) => Math.max(0, (whole * scale - visible) / 2);
  const [aside, above] = [room(picture.width, frame.width), room(picture.height, frame.height)];
  return { scale, x: between(-aside, x, aside), y: between(-above, y, above) };
}

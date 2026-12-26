const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;

/** How wide a text is in the site's own type, in pixels. `size` in rem. */
export function textWidth(text: string, size: number) {
  const key = `${size} ${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = `600 ${size * Number.parseFloat(getComputedStyle(document.documentElement).fontSize)}px ${getComputedStyle(document.body).fontFamily}`;
  const width = pen.measureText(text).width;
  widths.set(key, width);
  return width;
}

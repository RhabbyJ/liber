import sharp from "sharp";

/** The widths pages ask for: a list row, a card or phone screen, and a large screen. */
const PHOTO_WIDTHS = [320, 960, 2048];
const MAX_PIXELS = 60_000_000;

type PhotoVariants = {
  files: { bytes: Uint8Array<ArrayBuffer>; width: number }[];
  height: number;
  /** A few blurred pixels as a data URL, shown until the photo has loaded. */
  placeholder: string;
  width: number;
};

/**
 * Re-encodes a photo in the sizes pages use. Only the picture survives: a camera also writes where
 * and when it was taken into the file. Throws when the bytes are not a readable picture.
 */
export async function photoVariants(input: Uint8Array): Promise<PhotoVariants> {
  const upright = await sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({ fit: "inside", height: 2 * PHOTO_WIDTHS.at(-1)!, width: PHOTO_WIDTHS.at(-1)!, withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toColorspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { channels, height, width } = upright.info;
  const picture = () => sharp(upright.data, { raw: { channels, height, width } });
  const widths = [...PHOTO_WIDTHS.filter((candidate) => candidate < width), width];
  const [placeholder, ...files] = await Promise.all([
    picture().resize({ width: 16 }).webp({ effort: 0, quality: 30 }).toBuffer(),
    ...widths.map((size) => picture().resize({ width: size }).webp({ quality: size > 960 ? 76 : 80 }).toBuffer()),
  ]);
  return {
    files: files.map((bytes, index) => ({ bytes: new Uint8Array(bytes), width: widths[index] })),
    height,
    placeholder: `data:image/webp;base64,${placeholder.toString("base64")}`,
    width,
  };
}

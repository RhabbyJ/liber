import sharp from "sharp";

type FileType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

/** Scans can be large. Beyond this a picture is a trap, not a document. */
const MAX_PIXELS = 120_000_000;
/** Some programs write a few bytes in front of a PDF. Viewers look this far, so we do too. */
const PDF_START = 1_024;

const textOf = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

/** What a file is, by its own first bytes. Its name and what the browser says about it prove nothing. */
export function fileType(bytes: Uint8Array): FileType | null {
  const start = textOf(bytes.subarray(0, PDF_START));
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("RIFF") && start.slice(8, 12) === "WEBP") return "image/webp";
  return start.includes("%PDF-") ? "application/pdf" : null;
}

/** What is wrong with a document, in words, or null when a reviewer can open it. */
export async function documentProblem(bytes: Uint8Array, type: FileType) {
  if (type === "application/pdf") return isWholePdf(textOf(bytes)) ? null : "This PDF can't be opened. Save it again, or send a photo of it.";
  try {
    await sharp(bytes, { failOn: "error", limitInputPixels: MAX_PIXELS }).stats();
    return null;
  } catch {
    return "This picture can't be opened. Take it again, or save it as JPG.";
  }
}

/**
 * What goes wrong with PDFs is that only a part of them was saved. A whole one says after its last object where its
 * table of contents is, and that names the root of its pages. The pages are not unpacked here: a small file can unpack
 * to more than a server can hold.
 */
function isWholePdf(text: string) {
  const lastObject = text.lastIndexOf("endobj");
  return lastObject > 0 && text.indexOf("startxref", lastObject) > 0 && /\/Root\s+\d+\s+\d+\s+R/.test(text);
}

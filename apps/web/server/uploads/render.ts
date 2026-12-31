import { PDFDocument } from "pdf-lib";
import sharp, { type Sharp } from "sharp";
import type { FileType } from "./inspect";

/** Scans can be large. Beyond this a picture is a trap, not a document. */
const MAX_PIXELS = 120_000_000;
const MAX_PAGES = 25;
/** The longer side of a page or photo. Enough to read the small print of a letter. */
const SIDE = 2_200;
/** Twice the size it would have on paper, at 72 dots an inch. */
const SCALE = 2;
const TIME_MS = 45_000;

type Rendered = { bytes: Uint8Array<ArrayBuffer>; mimeType: "application/pdf" | "image/jpeg" } | { problem: string };

/**
 * Makes a new file of what somebody sent: a picture of the photo, or a PDF with a picture of every page. Only this one is kept
 * and shown. Whatever else was in there (scripts, links, attached files, where a photo was taken) reaches nobody, so there is no
 * need to ask a scanner whether it was harmful. `problem`: why that can't be done, in words for its owner.
 */
export async function renderDocument(bytes: Uint8Array, type: FileType): Promise<Rendered> {
  if (type === "application/pdf") return renderPdf(bytes);
  try {
    return { bytes: new Uint8Array(await picture(sharp(bytes, { failOn: "error", limitInputPixels: MAX_PIXELS }).rotate())), mimeType: "image/jpeg" };
  } catch {
    return { problem: "This picture can't be opened. Take it again, or save it as JPG." };
  }
}

const picture = (image: Sharp) => image.resize({ fit: "inside", height: SIDE, width: SIDE, withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 84 }).toBuffer();

async function renderPdf(bytes: Uint8Array): Promise<Rendered> {
  const { PDFiumLibrary } = await import("@hyzyla/pdfium");
  const until = Date.now() + TIME_MS;
  // One for each file: whatever a broken one does to it is gone with it.
  const library = await PDFiumLibrary.init();
  try {
    const source = await library.loadDocument(bytes);
    try {
      const count = source.getPageCount();
      if (!count) return { problem: "This PDF has no pages." };
      if (count > MAX_PAGES) return { problem: `This PDF has ${count} pages. Send only the ones that matter, up to ${MAX_PAGES}.` };
      const made = await PDFDocument.create();
      for (const page of source.pages()) {
        if (Date.now() > until) return { problem: "This PDF takes too long to open. Send a photo of it." };
        const { originalHeight: height, originalWidth: width } = page.getOriginalSize();
        const longest = Math.max(height, width);
        if (!(longest > 0)) return { problem: UNREADABLE };
        const { data } = await page.render({
          render: ({ data: raw, height: rows, width: columns }) => picture(sharp(raw, { raw: { channels: 4, height: rows, width: columns } })), renderFormFields: true, scale: Math.min(SCALE, SIDE / longest),
        });
        made.addPage([width, height]).drawImage(await made.embedJpg(data), { height, width, x: 0, y: 0 });
      }
      return { bytes: new Uint8Array(await made.save()), mimeType: "application/pdf" };
    } finally {
      source.destroy();
    }
  } catch (error) {
    return { problem: /password/i.test(String(error)) ? "This PDF needs a password. Save it without one, or send a photo of it." : UNREADABLE };
  } finally {
    library.destroy();
  }
}

const UNREADABLE = "This PDF can't be opened. Save it again, or send a photo of it.";

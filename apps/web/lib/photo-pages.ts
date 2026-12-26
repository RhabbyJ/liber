import { FILE_RULES } from "@liber/validators";
import { drawPicture, openPicture, toJpeg } from "./draw-picture";
import { countOf, listOf } from "./format";
import { photoPdf, type PdfPage } from "./photo-pdf";

/** The most photos one document is made of. */
export const MAX_PAGES = 20;
/** Pixels along the longer side: enough for the small print of a letter. */
const SHARP = 2_600;
const PREVIEW = 240;
/** What a document that is too large is tried with, one after the other. */
const SMALLER = [2_000, 1_500, 1_100];

/** A photo that is one page of a document. */
export type PhotoPage = PdfPage & { id: string; name: string; /** A small copy to look at. */ preview: string };

/**
 * Opens a photo as a page: upright, and without what the camera has noted about where it was taken. Null when this
 * browser cannot open it.
 */
export async function readPage(file: File): Promise<PhotoPage | null> {
  const picture = await openPicture(file);
  if (!picture) return null;
  try {
    const page = await asPage(picture, SHARP, 0.85);
    return page && {
      ...page, id: crypto.randomUUID(), name: `${file.name.replace(/\.[^.]{1,8}$/, "")}.jpg`,
      preview: drawPicture(picture, PREVIEW, PREVIEW).toDataURL("image/jpeg", 0.7),
    };
  } finally {
    picture.close();
  }
}

/** Every photo that did not become a page is said: a letter without one of them would be sent back. */
export function whatIsMissing(unreadable: string[], tooMany: number) {
  if (!unreadable.length && !tooMany) return null;
  const said = [
    unreadable.length > 1 ? "These photos can't be opened here. Save them as JPG, or take new ones."
      : unreadable.length ? "This photo can't be opened here. Save it as JPG, or take a new one." : "",
    tooMany ? `${MAX_PAGES} pages are the most. ${countOf(tooMany, "photo was", "photos were")} left out.` : "",
  ];
  return { message: said.filter(Boolean).join(" "), name: unreadable.length > 3 ? countOf(unreadable.length, "photo") : listOf(unreadable) };
}

/** What is sent: a single photo as it is, several as one PDF. Many pages get less sharp rather than being too large. */
export async function fileOf(pages: readonly PhotoPage[], title: string, shrink = smaller): Promise<File> {
  if (pages.length === 1) return new File([pages[0]!.jpeg], pages[0]!.name, { type: "image/jpeg" });
  let pdf = photoPdf(pages);
  for (const size of SMALLER) {
    if (pdf.size <= FILE_RULES.document.maxBytes) break;
    const less: PdfPage[] = [];
    for (const page of pages) less.push(await shrink(page, size));
    pdf = photoPdf(less);
  }
  return new File([pdf], `${title}.pdf`, { type: "application/pdf" });
}

async function asPage(picture: ImageBitmap, size: number, quality: number): Promise<PdfPage | null> {
  const page = drawPicture(picture, size, size);
  const jpeg = await toJpeg(page, quality);
  return jpeg && { height: page.height, jpeg, width: page.width };
}

async function smaller(page: PdfPage, size: number): Promise<PdfPage> {
  const picture = await openPicture(page.jpeg);
  if (!picture) return page;
  try {
    return await asPage(picture, size, 0.75) ?? page;
  } finally {
    picture.close();
  }
}

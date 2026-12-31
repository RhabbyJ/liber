import { PDFDocument, PDFName, PDFString, rgb } from "pdf-lib";
import sharp from "sharp";
import { expect, it } from "vitest";
import { renderDocument } from "./render";

const textOf = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
async function made(bytes: Uint8Array, type: Parameters<typeof renderDocument>[1]) {
  const answer = await renderDocument(bytes, type);
  if ("problem" in answer) throw new Error(answer.problem);
  return answer;
}

/** Red at the top, blue at the bottom, a link, a script and an attached file. */
async function pdf(pages = 2) {
  const file = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) {
    const page = file.addPage([612, 792]);
    page.drawRectangle({ color: rgb(1, 0, 0), height: 396, width: 612, x: 0, y: 396 });
    page.drawRectangle({ color: rgb(0, 0, 1), height: 396, width: 612, x: 0, y: 0 });
  }
  file.catalog.set(PDFName.of("OpenAction"), file.context.obj({ JS: PDFString.of("app.alert('marker-script')"), S: "JavaScript", Type: "Action" }));
  await file.attach(new TextEncoder().encode("marker-attachment"), "marker-name.exe", { mimeType: "application/octet-stream" });
  return file.save({ useObjectStreams: false });
}

it("keeps the pages of a PDF as pictures and nothing else that was in it", async () => {
  const sent = await pdf();
  expect(textOf(sent)).toContain("marker-script");
  const { bytes, mimeType } = await made(sent, "application/pdf");
  expect(mimeType).toBe("application/pdf");
  const opened = await PDFDocument.load(bytes);
  expect(opened.getPages().map((page) => page.getSize())).toEqual([{ height: 792, width: 612 }, { height: 792, width: 612 }]);
  expect(textOf(await opened.save({ useObjectStreams: false }))).not.toMatch(/marker-|JavaScript|OpenAction|EmbeddedFile/);
  // The colors are the right way round, and the page is not upside down.
  const at = textOf(bytes).indexOf("\xff\xd8\xff");
  const { data, info } = await sharp(bytes.slice(at)).raw().toBuffer({ resolveWithObject: true });
  const pixel = (row: number) => [...data.subarray((row * info.width + 5) * info.channels, (row * info.width + 5) * info.channels + 3)].map((value) => Math.round(value / 255));
  expect([info.width, info.height, pixel(20), pixel(info.height - 20)]).toEqual([1_224, 1_584, [1, 0, 0], [0, 0, 1]]);
});

it("makes a new photo without what the camera wrote into it", async () => {
  const photo = await sharp({ create: { background: "#5bb43f", channels: 3, height: 3_000, width: 1_500 } }).withExif({ IFD0: { Copyright: "marker-camera" } }).jpeg().toBuffer();
  expect(textOf(photo)).toContain("marker-camera");
  const { bytes, mimeType } = await made(photo, "image/jpeg");
  expect(mimeType).toBe("image/jpeg");
  expect(textOf(bytes)).not.toContain("marker-camera");
  expect(await sharp(bytes).metadata()).toMatchObject({ height: 2_200, width: 1_100 });
});

it("says in words what it cannot open", async () => {
  const problemOf = async (bytes: Uint8Array, type: Parameters<typeof renderDocument>[1]) => { const answer = await renderDocument(bytes, type); return "problem" in answer ? answer.problem : null; };
  expect(await problemOf(new TextEncoder().encode("%PDF-1.7 and then nothing"), "application/pdf")).toContain("can't be opened");
  expect(await problemOf(await pdf(26), "application/pdf")).toContain("has 26 pages");
  expect(await problemOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), "image/jpeg")).toContain("can't be opened");
});

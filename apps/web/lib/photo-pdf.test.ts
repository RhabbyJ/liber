import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { documentProblem, fileType } from "../server/uploads/inspect";
import { photoPdf } from "./photo-pdf";

// Bytes that are no text, so a wrong count shows.
const photo = (size: number, width: number, height: number) => ({ height, jpeg: new Blob([Uint8Array.from({ length: size }, (_, at) => (at * 7) % 256)]), width });
const pages = [photo(1_000, 1_950, 2_600), photo(37, 2_600, 1_950), photo(5_000, 800, 2_600)];
const read = async (pdf: Blob) => { const bytes = new Uint8Array(await pdf.arrayBuffer()); return { bytes, text: Buffer.from(bytes).toString("latin1") }; };

it("says where every part of the file begins", async () => {
  const { text } = await read(photoPdf(pages));
  const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  // A row of the table has twenty bytes, the end of the line included.
  const [name, size, ...rows] = text.slice(table, text.indexOf("trailer") - 1).split("\n");
  expect([name, size, rows.length, new Set(rows.map(({ length }) => length))]).toEqual(["xref", "0 12", 12, new Set([19])]);
  rows.slice(1).forEach((row, index) => expect(text.slice(Number(row.slice(0, 10))).startsWith(`${index + 1} 0 obj\n`)).toBe(true));
});

it("holds the photos as they are, each on a sheet that lies the same way", async () => {
  const { bytes, text } = await read(photoPdf(pages));
  const opened = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
  expect(opened.getPages().map((page) => page.getSize())).toEqual([{ height: 792, width: 612 }, { height: 612, width: 792 }, { height: 792, width: 612 }]);
  const start = text.indexOf("stream\n", text.indexOf("/Height 1950")) + 7;
  expect(bytes.slice(start, start + 37)).toEqual(new Uint8Array(await pages[1]!.jpeg.arrayBuffer()));
  expect(text.slice(start + 37).startsWith("\nendstream\nendobj\n")).toBe(true);
  // As large as it fits, in the middle.
  expect(text).toContain("q 243.69 0.00 0.00 792.00 184.15 0.00 cm /Photo Do Q");
});

it("is a document for the server", async () => {
  const { bytes } = await read(photoPdf(pages.slice(0, 1)));
  expect(fileType(bytes)).toBe("application/pdf");
  expect(await documentProblem(bytes, "application/pdf")).toBeNull();
});

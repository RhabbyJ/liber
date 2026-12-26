/** One page: a photo as a JPG, with its size in pixels. */
export type PdfPage = { height: number; jpeg: Blob; width: number };

/** A sheet of US letter paper, in points. */
const [SHORT, LONG] = [612, 792];

/**
 * Photos of paper as one PDF: every photo as large as it fits on a sheet of its own, upright or across. A PDF is a list
 * of numbered objects, and at its end where each of them begins, counted in bytes. JPGs go in as they are, so this needs
 * no library.
 */
export function photoPdf(pages: readonly PdfPage[]): Blob {
  const parts: BlobPart[] = ["%PDF-1.4\n"];
  let length = 9;
  const starts: number[] = [];
  const add = (part: Blob | string) => { parts.push(part); length += typeof part === "string" ? part.length : part.size; };
  const object = (number: number, content: string, stream?: Blob | string) => {
    starts[number] = length;
    add(`${number} 0 obj\n${content}\n`);
    if (stream !== undefined) { add("stream\n"); add(stream); add("\nendstream\n"); }
    add("endobj\n");
  };

  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${3 * index + 3} 0 R`).join(" ")}] >>`);
  pages.forEach(({ height, jpeg, width }, index) => {
    const [page, photo, drawing] = [3 * index + 3, 3 * index + 4, 3 * index + 5];
    const [across, up] = width > height ? [LONG, SHORT] : [SHORT, LONG];
    const scale = Math.min(across / width, up / height);
    const place = [width * scale, 0, 0, height * scale, (across - width * scale) / 2, (up - height * scale) / 2].map((number) => number.toFixed(2)).join(" ");
    const draw = `q ${place} cm /Photo Do Q`;
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${across} ${up}] /Resources << /XObject << /Photo ${photo} 0 R >> >> /Contents ${drawing} 0 R >>`);
    object(photo, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>`, jpeg);
    object(drawing, `<< /Length ${draw.length} >>`, draw);
  });

  const table = length;
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

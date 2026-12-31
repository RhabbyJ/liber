export type FileType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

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

import { PDFDocument } from "pdf-lib";

/**
 * Test double for ./storage that keeps files in memory. Use it from a vi.mock factory:
 *
 *   vi.mock("./storage", async () => (await import("./storage.test-helper")).fakeStorage);
 */
const files = new Map<string, Uint8Array>();
const key = (bucket: string, path: string) => `${bucket}/${path}`;

export const fakeStorage = {
  BUCKETS: { document: "verification-documents", photo: "property-images" },
  copyFile: async (bucket: string, from: string, to: string) => {
    const file = files.get(key(bucket, from));
    if (file) files.set(key(bucket, to), file);
    return Boolean(file);
  },
  readFile: async (bucket: string, path: string) => files.get(key(bucket, path)) ?? null,
  removeAll: async (bucket: string, path: string) => {
    for (const name of files.keys()) if (name === key(bucket, path) || name.startsWith(`${key(bucket, path)}/`)) files.delete(name);
  },
  removeFiles: async (bucket: string, paths: string[]) => { for (const path of paths) files.delete(key(bucket, path)); },
  storeFile: async (bucket: string, path: string, bytes: Uint8Array) => { files.set(key(bucket, path), bytes); },
  uploadAddress: async (bucket: string, path: string) => (files.has(key(bucket, path)) ? null : `test:${key(bucket, path)}`),
};

/** One empty page that can really be opened. */
export async function smallPdf() {
  const file = await PDFDocument.create();
  file.addPage([200, 200]);
  return Buffer.from(await file.save());
}

/** What the browser does with the address it got. */
export function arrive(url: string | null, bytes: Uint8Array) {
  if (!url) throw new Error("There is no address to send this to.");
  files.set(url.slice("test:".length), bytes);
}

/** The names of all files that belong to something, without the part up to its id. */
export const filesOf = (id: string) => [...files.keys()].filter((name) => name.includes(id)).map((name) => name.slice(name.indexOf(id) + id.length + 1)).sort();

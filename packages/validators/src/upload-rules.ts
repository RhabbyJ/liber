// What the browser may tell people about a file before it is sent. The server looks into every file itself.
import type { BuyerDocument, HomeDocument } from "./admin-rules";

const MB = 1024 * 1024;
const PICTURES = ["image/jpeg", "image/png", "image/webp"] as const;

export const FILE_RULES = {
  document: { accepted: "PDF, JPG, PNG or WebP", maxBytes: 20 * MB, maxText: "20 MB", types: ["application/pdf", ...PICTURES] },
  photo: { accepted: "JPG, PNG or WebP", maxBytes: 10 * MB, maxText: "10 MB", types: [...PICTURES] },
} as const satisfies Record<string, { accepted: string; maxBytes: number; maxText: string; types: readonly string[] }>;
export type FileRule = keyof typeof FILE_RULES;

/** The most photos one home can have. */
export const MAX_PHOTOS = 50;

/** What a file is for. A document always proves exactly one thing. `version` counts the addresses of a home: the one it was shown with. */
export type UploadPurpose =
  | { homeId: string; kind: "PHOTO"; version: number }
  | { evidence: HomeDocument; homeId: string; kind: "OWNERSHIP"; version: number }
  | { kind: BuyerDocument };

export const ruleFor = ({ kind }: UploadPurpose): FileRule => (kind === "PHOTO" ? "photo" : "document");

/** What is wrong with a file before it is even sent, in words, or null. */
export function fileProblem(rule: FileRule, { size, type }: { size: number; type: string }) {
  const { accepted, maxBytes, maxText, types } = FILE_RULES[rule];
  if (size <= 0) return "This file is empty.";
  if (!(types as readonly string[]).includes(type)) return `This kind of file doesn't work here. Use ${accepted}.`;
  return size > maxBytes ? `This file is too large. The most is ${maxText}.` : null;
}

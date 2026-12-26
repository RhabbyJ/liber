import { z } from "zod";
import { BUYER_DOCUMENTS, HOME_DOCUMENTS } from "./admin-rules";
import { valuesOf } from "./catalog";
import { rowId, uuid } from "./text";
import { fileProblem, ruleFor, type UploadPurpose } from "./upload-rules";

export * from "./upload-rules";

const home = { homeId: rowId, version: z.number().int().min(1) };
const uploadPurpose: z.ZodType<UploadPurpose> = z.discriminatedUnion("kind", [
  z.object({ ...home, kind: z.literal("PHOTO") }),
  z.object({ ...home, evidence: z.enum(valuesOf(HOME_DOCUMENTS)), kind: z.literal("OWNERSHIP") }),
  z.object({ kind: z.enum(valuesOf(BUYER_DOCUMENTS)) }),
]);

export const startUploadSchema = z.object({
  /** Chosen by the browser, so asking twice is still one upload. */
  id: uuid,
  name: z.string().max(1_000),
  purpose: uploadPurpose,
  size: z.number().int().max(1_000_000_000),
  type: z.string().max(200),
}).superRefine((file, context) => {
  const message = fileProblem(ruleFor(file.purpose), file);
  if (message) context.addIssue({ code: "custom", message });
});
export type StartUpload = z.output<typeof startUploadSchema>;

export const finishUploadSchema = z.object({
  /** Where a photo goes among the others. Photos sent together arrive in any order. */
  order: z.number().int().min(0).max(1_000_000).optional(),
});

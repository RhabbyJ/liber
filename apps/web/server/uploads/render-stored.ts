import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@liber/db";
import { AppError, notFound } from "../core/errors";
import { fileType } from "./inspect";
import { renderDocument } from "./render";
import { readFile, storeFile } from "./storage";

/** A paper from before 2027 is still the file that was sent. The first time somebody opens it, it becomes one of ours. Answers its kind. */
export async function renderStored({ id, storageBucket, storagePath }: Prisma.VerificationDocumentGetPayload<{ select: { id: true; storageBucket: true; storagePath: true } }>) {
  const bytes = await readFile(storageBucket, storagePath);
  if (!bytes) throw notFound("This file is no longer stored.");
  const type = fileType(bytes);
  const made = type && await renderDocument(bytes, type);
  if (!made || "problem" in made) throw new AppError("BAD_FILE", "This file can't be opened safely. Ask for a new one.", { status: 422 });
  await storeFile(storageBucket, storagePath, made.bytes, made.mimeType);
  await prisma.verificationDocument.update({
    data: { fileSha256: createHash("sha256").update(made.bytes).digest("hex"), fileSizeBytes: made.bytes.length, isRendered: true, mimeType: made.mimeType }, select: { id: true }, where: { id },
  });
  return made.mimeType;
}

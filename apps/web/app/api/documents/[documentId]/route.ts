import { prisma } from "@liber/db";
import { rowId } from "@liber/validators";
import { z } from "zod";
import { audit } from "../../../../server/audit";
import { hasRole } from "../../../../server/authz";
import { notFound, unavailable } from "../../../../server/core/errors";
import { limit } from "../../../../server/core/limit";
import { route } from "../../../../server/core/route";
import { homeName } from "../../../../server/homes/facts";
import { createSupabaseAdminClient } from "../../../../server/supabase";
import { renderStored } from "../../../../server/uploads/render-stored";

/** On a slow line 20 MB take minutes. */
export const maxDuration = 300;

/** What a browser may show. The kind was read from the file itself when it arrived, never from its name. */
const SHOWN: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * One private document, for the person it belongs to and for admins. The bytes come through here, so no link to the
 * file ever leaves the server, and it is written down when an admin opens somebody's document.
 */
export const GET = route({ limit: { max: 60, name: "document-read", per: 60 }, name: "GET /api/documents/[documentId]", params: z.object({ documentId: rowId }) },
  async ({ params: { documentId }, user }) => {
    const document = await prisma.verificationDocument.findUnique({
      select: {
        documentType: true, fileRemovedAt: true, id: true, isRendered: true, mimeType: true, property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } }, reviewStatus: true, storageBucket: true,
        storagePath: true, userId: true,
      },
      where: { id: documentId },
    });
    const mine = document?.userId === user.id;
    // What its owner took back is nobody else's business any more.
    if (!document || (!mine && (!hasRole(user, "ADMIN") || document.reviewStatus === "WITHDRAWN"))) throw notFound();
    if (document.fileRemovedAt) throw notFound("This file was deleted, because nobody needs it anymore.");
    // Each one can be 20 MB, and staff read more of them in a day than any owner.
    if (mine) await limit({ max: 200, name: "document-read-day", per: 86_400 }, user.id);

    const mimeType = document.isRendered ? document.mimeType : await renderStored(document);
    const storage = createSupabaseAdminClient({ streams: true })?.storage.from(document.storageBucket);
    if (!storage) throw unavailable();
    if (!mine) {
      const details = document.property ? { address: homeName(document.property) } : undefined;
      await audit(prisma, { action: "document.opened", actorId: user.id, details, target: { id: documentId, type: "document" } });
    }
    const { data, error } = await storage.download(document.storagePath).asStream();
    if (error || !data) {
      const { status, statusCode } = (error ?? {}) as { status?: number; statusCode?: string };
      throw status === 404 || statusCode === "404" ? notFound("This file is no longer stored.") : unavailable(error);
    }
    const ending = SHOWN[mimeType ?? ""];
    const name = `${document.documentType.toLowerCase().replaceAll("_", "-")}.${ending ?? "bin"}`;
    return new Response(data, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${ending ? "inline" : "attachment"}; filename="${name}"`,
        "Content-Type": ending ? mimeType! : "application/octet-stream",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

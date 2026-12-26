import { prisma } from "@liber/db";
import sharp from "sharp";
import { z } from "zod";
import { hasRole } from "../../../../server/authz";
import { notFound } from "../../../../server/core/errors";
import { route } from "../../../../server/core/route";
import { homeShown } from "../../../../server/deals/deals";
import { BUCKETS, readFile } from "../../../../server/uploads/storage";

const params = z.object({ imageId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });
const query = z.object({ w: z.coerce.number().int().min(1).max(4096).catch(2048) });

/**
 * One photo of a home, for its owner, for admins, and for the buyer it was shown to: while their invite is alive, and
 * afterwards as long as homeShown says so, the home is not archived and has not become another one. The bytes come through here,
 * so no link to the file ever leaves the server.
 */
export const GET = route({ limit: { max: 600, name: "photo-read", per: 60 }, name: "GET /api/property-images/[imageId]", params, query },
  async ({ params: { imageId }, query: { w }, user }) => {
    const [photo] = await prisma.$queryRaw<{ storagePath: string; widths: number[] }[]>`
      SELECT photo."storagePath", photo.widths
      FROM public."PropertyImage" photo JOIN public."SellerProperty" home ON home.id = photo."propertyId"
      WHERE photo.id = ${imageId} AND (home."ownerUserId" = ${user.id}::uuid OR ${hasRole(user, "ADMIN")} OR home."archivedAt" IS NULL AND home."identityVersion" = photo."propertyIdentityVersion" AND EXISTS (
        SELECT 1 FROM app_private.deals deal JOIN public."Invite" invite ON invite.id = deal.invite_id
        WHERE deal.property_id = home.id AND deal.buyer_id = ${user.id}::uuid AND invite."propertyIdentityVersion" = photo."propertyIdentityVersion"
          AND ${homeShown}))`;
    if (!photo) throw notFound();

    const width = photo.widths.find((candidate) => candidate >= w) ?? photo.widths.at(-1);
    const bytes = await readFile(BUCKETS.photo, width ? `${photo.storagePath}/${width}.webp` : photo.storagePath);
    if (!bytes) throw notFound("This photo is no longer stored.");
    return new Response(width ? bytes : await withoutItsStory(bytes, w), {
      headers: {
        // Kept in this browser only, and only for this session: signing out changes the cookie.
        "Cache-Control": "private, max-age=3600",
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        Vary: "Cookie",
      },
    });
  });

/** Photos from before 2026-12 are kept as they came from the camera, which also writes down where and when it was. Only the picture leaves. */
async function withoutItsStory(photo: Uint8Array, width: number) {
  return new Uint8Array(await sharp(photo).rotate().resize({ width: Math.min(width, 2048), withoutEnlargement: true }).webp({ quality: 78 }).toBuffer());
}

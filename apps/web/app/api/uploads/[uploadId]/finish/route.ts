import { finishUploadSchema, uuid } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../../../server/core/route";
import { finishUpload } from "../../../../../server/uploads/finish";

/** Large photos are made into several sizes here, and papers into pictures: longer than render.ts gives itself. */
export const maxDuration = 120;

/** Checks a file that has arrived and makes it count. */
export const POST = route({
  body: finishUploadSchema, limit: { max: 900, name: "upload-finish", per: 3_600 }, name: "POST /api/uploads/[uploadId]/finish", params: z.object({ uploadId: uuid }),
}, ({ body, params, user }) => finishUpload(user, params.uploadId, body));

import { startUploadSchema } from "@liber/validators";
import { route } from "../../../server/core/route";
import { startUpload } from "../../../server/uploads/start";

/** Opens an upload and answers where to send the file. Asking again with the same id continues the same upload. */
export const POST = route({ body: startUploadSchema, limit: { max: 900, name: "upload-start", per: 3_600 }, name: "POST /api/uploads" },
  ({ body, user }) => startUpload(user, body));

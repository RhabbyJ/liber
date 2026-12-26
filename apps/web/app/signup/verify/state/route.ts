import { isConfirmedElsewhere } from "../../../../server/account/codes";
import { waiting } from "../../../../server/account/notes";
import { errorResponse, privateJson } from "../../../../server/core/route";

/** The open code page asks this every few seconds. It is only ever about the sign-up of this very browser. */
export async function GET() {
  try {
    return privateJson({ state: !await waiting() ? "gone" : await isConfirmedElsewhere() ? "confirmed" : "waiting" });
  } catch (error) {
    return errorResponse("GET /signup/verify/state", error);
  }
}

import { loiDraftSchema, uuid } from "@liber/validators";
import { z } from "zod";
import { privateJson, route } from "../../../../../../server/core/route";
import { saveDraft } from "../../../../../../server/loi/draft";

/** Saves while somebody writes. 409: DRAFT_CHANGED comes with the newer draft of another tab or device, LETTER_CHANGED. */
export const PUT = route({
  body: loiDraftSchema, limit: { max: 900, name: "loi-draft", per: 3600 }, maxBytes: 256 * 1024, name: "PUT /api/loi/negotiations/[negotiationId]/draft",
  params: z.object({ negotiationId: uuid }),
}, async ({ body, params, user }) => {
  const saved = await saveDraft(user.id, params.negotiationId, body);
  return "newer" in saved ? privateJson({ code: "DRAFT_CHANGED", draft: saved.newer, error: "This letter was changed in another tab or on another device." }, 409) : saved;
});

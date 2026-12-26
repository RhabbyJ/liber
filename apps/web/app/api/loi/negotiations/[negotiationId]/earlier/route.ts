import { uuid } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../../../../server/core/route";
import { earlierLetters } from "../../../../../../server/loi/earlier";

/** The letters somebody has sent before, for using their terms again in this one. `more`: there are older ones, too. */
export const GET = route({ name: "GET /api/loi/negotiations/[negotiationId]/earlier", params: z.object({ negotiationId: uuid }) },
  async ({ params, user }) => earlierLetters(user.id, params.negotiationId));

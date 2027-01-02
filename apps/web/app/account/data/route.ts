import { dayKey } from "../../../lib/format";
import { myData } from "../../../server/account/data";
import { route } from "../../../server/core/route";

/** Everything we keep about whoever asks, as a file for them. */
export const GET = route({ limit: { max: 5, name: "my-data", per: 86_400 }, name: "GET /account/data" }, async ({ user }) =>
  new Response(JSON.stringify(await myData(user.id), null, 2), {
    headers: {
      "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="liberdoor-${dayKey(new Date())}.json"`, "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff",
    },
  }));

import { z } from "zod";
import { readAddress } from "../../../../lib/property-address-text";
import { limit } from "../../../../server/core/limit";
import { route } from "../../../../server/core/route";
import { findAddresses, isCountyZip } from "../../../../server/homes/address";

const body = z.object({ text: z.string().max(200) });
/** More than anybody types in a day. Everybody together has 3,000 (server/homes/address.ts), and one account must not use them up. */
const PER_DAY = { max: 500, name: "home-address-day", per: 86_400 };

/** Addresses in the county for what a seller types. Sent as a body, so nobody's address ends up in a log. */
export const POST = route({ body, limit: { max: 400, name: "home-address", per: 3_600 }, name: "POST /api/property/addresses", role: "SELLER" },
  async ({ body: { text }, user }) => {
    const { zip } = readAddress(text);
    if (zip && !await isCountyZip(zip)) return { hits: [], outside: true };
    await limit(PER_DAY, user.id);
    const hits = await findAddresses(text);
    return { hits: hits.map(({ city, label, line1, zip }) => ({ city, label, street: line1, zip })), outside: false };
  });

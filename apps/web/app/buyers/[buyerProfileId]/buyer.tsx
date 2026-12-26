import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BuyerNotice } from "../../../components/buyer/buyer-notice";
import { BuyerDetails } from "../../../components/buyer/buyer-page";
import { LAST_HOME } from "../../../components/buyer/last-home";
import { dateTime } from "../../../lib/format";
import { buyerPage } from "../../../server/buyers/buyer-page";
import { BUYERS_A_DAY } from "../../../server/buyers/opened";
import { requireUser } from "../../../server/session";

export type BuyerRoute = { params: Promise<{ buyerProfileId: string }>; searchParams: Promise<{ home?: string | string[] }> };

/** Read once for the title and the page. */
const read = cache(async (id: string, home: string | undefined, preloads: boolean) => {
  const viewer = await requireUser(`/buyers/${id}${home ? `?home=${encodeURIComponent(home)}` : ""}`);
  return buyerPage(viewer, id, { home, lastHome: (await cookies()).get(LAST_HOME)?.value, preloads });
});

async function pageOf({ params, searchParams }: BuyerRoute, preloads: boolean) {
  const [{ buyerProfileId }, { home }] = await Promise.all([params, searchParams]);
  return read(buyerProfileId, typeof home === "string" ? home : undefined, preloads);
}

export async function buyerTitle(route: BuyerRoute, preloads: boolean) {
  const page = await pageOf(route, preloads);
  return page && "buyer" in page ? page.buyer.person.name : "Buyer";
}

/** The same page over the map and on its own. `preloads`: links to it load it ahead, see buyerPage(). */
export async function Buyer({ preloads, ...route }: BuyerRoute & { preloads: boolean }) {
  const page = await pageOf(route, preloads);
  if (!page) notFound();
  if ("blocked" in page) return <BuyerNotice actions={<Link className="button secondary" href="/account#blocked">See who you blocked</Link>} icon="lock" title="You blocked this buyer" />;
  if ("until" in page) {
    return (
      <BuyerNotice actions={<Link className="button secondary" href="/saved/viewed">See who you opened</Link>} icon="clock" title={`You've opened ${BUYERS_A_DAY} buyers today`}>
        That&apos;s the most in 24 hours, so that nobody copies the whole directory. You can open new ones again on {dateTime(page.until)}. The ones you opened today stay open for you.
      </BuyerNotice>
    );
  }
  return <BuyerDetails page={page} />;
}

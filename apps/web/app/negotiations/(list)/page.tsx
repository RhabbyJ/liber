import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "../../../components/invites/live-refresh";
import { Letters } from "../../../components/loi/letter-list";
import { Empty } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { Tabs } from "../../../components/ui/tabs";
import { hasRole } from "../../../server/authz";
import { myLetters } from "../../../server/loi/list";
import { requireUser } from "../../../server/session";

const TITLE = "Letters of intent";
export const metadata: Metadata = { title: TITLE };

type Side = "buyer" | "seller";
const STEP = 10;
const MOST = 200;
/** `home`: only what came in for this one. */
const hrefOf = (side: Side, { home, past = STEP }: { home?: string; past?: number } = {}) => `/negotiations?${home ? `home=${home}` : `side=${side}`}${past > STEP ? `&past=${past}` : ""}`;

/** Everything somebody negotiates, on the side that has something going on, or the one they choose. With `?home=`, what a seller received for that home. */
export default async function LettersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("/negotiations");
  const asked = await searchParams;
  const past = Math.min(Math.max(Math.trunc(Number(asked.past)) || STEP, STEP), MOST);
  const homeId = String(asked.home ?? "");
  const list = await myLetters(user.id, { homeId, past, side: asked.side === "buyer" ? "BUYER" : asked.side === "seller" ? "SELLER" : undefined });
  const { filtered, open, sides, turns } = list;
  const side: Side = list.side === "BUYER" ? "buyer" : "seller";
  const tabs = sides.length > 1 && !filtered ? (
    <Tabs
      current={hrefOf(side)} items={[{ count: turns.BUYER, href: hrefOf("buyer"), label: "You buy" }, { count: turns.SELLER, href: hrefOf("seller"), label: "You sell" }]} label={TITLE}
    />
  ) : null;
  // The next time runs out here; the page then says so by itself.
  const until = open.flatMap(({ deadline, runsOut }) => deadline ?? runsOut ?? []).sort()[0];
  return (
    <Page back={filtered ? { href: hrefOf("seller"), label: "All LOIs" } : undefined} tabs={tabs} title={`${TITLE} (LOI)`} width="wide">
      <LiveRefresh asOf={new Date().toISOString()} until={until} />
      {sides.length ? <Letters list={list} moreHref={past < MOST ? hrefOf(side, { home: filtered ? homeId : undefined, past: past + STEP }) : null} /> : (
        <Empty actions={<Link className="button" href="/messages">Open messages</Link>} icon="doc" title="No LOIs yet">
          {hasRole(user, "SELLER")
            ? "When a buyer sends you their terms for your home, the LOI shows up here. With more than one, you see them side by side."
            : "Once you talk with a seller, you can send them your price and terms on one page."}
        </Empty>
      )}
    </Page>
  );
}

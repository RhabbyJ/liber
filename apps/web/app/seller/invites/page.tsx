import type { Metadata } from "next";
import { HomeFilter } from "../../../components/invites/home-filter";
import { InviteTabs } from "../../../components/invites/invite-tabs";
import { LiveRefresh } from "../../../components/invites/live-refresh";
import { MoreInvites } from "../../../components/invites/more-invites";
import { NoneSent } from "../../../components/invites/none-sent";
import { PartLinks } from "../../../components/invites/part-links";
import { SentList } from "../../../components/invites/sent-list";
import { SellerAccessNote } from "../../../components/seller-access-note";
import { Page } from "../../../components/ui/page";
import { askedFrom } from "../../../lib/invite-list";
import { sentInvites } from "../../../server/invites/sent";
import { requireSessionRole } from "../../../server/session";

const HERE = "/seller/invites";

export const metadata: Metadata = { title: "Invites" };

export default async function SentInvitesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const seller = await requireSessionRole("SELLER", HERE);
  const asked = askedFrom(await searchParams);
  const list = await sentInvites(seller, asked);
  const { counts, homeId, homes, part, rows } = list;
  const next = rows[0]?.state;
  return (
    <Page tabs={<InviteTabs current={HERE} user={seller} />} title="Invites" width="wide">
      <LiveRefresh asOf={new Date().toISOString()} until={next?.kind === "waiting" ? next.replyBy : undefined} />
      <div className="stack">
        <SellerAccessNote user={seller} />
        {homes.length ? (
          <>
            <PartLinks counts={counts} current={part} homeId={homeId} path={HERE}>
              {homes.length > 1 ? <HomeFilter homeId={homeId} homes={homes} part={part} path={HERE} /> : null}
            </PartLinks>
            <SentList list={list} more={<MoreInvites homeId={homeId} list={list} path={HERE} steps={asked.steps} />} />
          </>
        ) : <NoneSent seller={seller} />}
      </div>
    </Page>
  );
}

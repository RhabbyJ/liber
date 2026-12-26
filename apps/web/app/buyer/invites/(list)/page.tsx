import type { Metadata } from "next";
import Link from "next/link";
import { SendNotes } from "../../../../components/buyer/note";
import { InviteTabs } from "../../../../components/invites/invite-tabs";
import { LiveRefresh } from "../../../../components/invites/live-refresh";
import { MoreInvites } from "../../../../components/invites/more-invites";
import { NoneReceived } from "../../../../components/invites/none-received";
import { PartLinks } from "../../../../components/invites/part-links";
import { ReceivedList } from "../../../../components/invites/received-list";
import { Page } from "../../../../components/ui/page";
import { askedFrom } from "../../../../lib/invite-list";
import { inviteList } from "../../../../server/invites/lists";
import { requireSessionRole } from "../../../../server/session";

const HERE = "/buyer/invites";

export const metadata: Metadata = { title: "Invites" };

export default async function ReceivedInvitesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSessionRole("BUYER", HERE);
  const { show, steps } = askedFrom(await searchParams);
  const list = await inviteList(user.id, "BUYER", { show, steps });
  const next = list.rows[0]?.state;
  return (
    <Page
      actions={list.counts.open + list.counts.waiting > 1 ? <Link className="button secondary" href={`${HERE}/compare`}>Compare homes</Link> : null}
      tabs={<InviteTabs current={HERE} user={user} />}
      title="Invites"
      width="wide"
    >
      <LiveRefresh asOf={new Date().toISOString()} until={next?.kind === "waiting" ? next.replyBy : undefined} />
      <SendNotes />
      {Object.values(list.counts).some(Boolean) ? (
        <div className="stack">
          <PartLinks counts={list.counts} current={list.part} path={HERE} />
          <ReceivedList list={list} more={<MoreInvites list={list} path={HERE} steps={steps} />} />
        </div>
      ) : <NoneReceived buyerProfile={user.buyerProfile} />}
    </Page>
  );
}

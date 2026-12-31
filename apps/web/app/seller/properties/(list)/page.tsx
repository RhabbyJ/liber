import { prisma } from "@liber/db";
import type { Metadata } from "next";
import Link from "next/link";
import { HomeCard, stepOf } from "../../../../components/homes/home-card";
import { HomeList } from "../../../../components/homes/home-list";
import { HomeStart } from "../../../../components/homes/home-start";
import { LiveRefresh } from "../../../../components/invites/live-refresh";
import { SellerAccessNote } from "../../../../components/seller-access-note";
import { Empty } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { Tabs } from "../../../../components/ui/tabs";
import { placeText } from "../../../../lib/home-text";
import { hasRole } from "../../../../server/authz";
import { fullText, listFull } from "../../../../server/homes/add";
import { ownHomes } from "../../../../server/homes/list";
import { requireSessionRole } from "../../../../server/session";
import { testingMode } from "../../../../server/testing-mode";

export const metadata: Metadata = { title: "Your homes" };

const HOMES = "/seller/properties";
const ARCHIVED = `${HOMES}?show=archived`;

export default async function HomesPage({ searchParams }: PageProps<"/seller/properties">) {
  const user = await requireSessionRole("SELLER", HOMES);
  const [homes, full, { show }] = await Promise.all([ownHomes(user), listFull(prisma, user.id), searchParams]);
  const archived = homes.filter(({ status }) => status.kind === "ARCHIVED");
  const active = homes.filter((home) => !archived.includes(home));
  const showsArchived = show === "archived" && archived.length > 0;
  const shown = showsArchived ? archived : active;
  /** The one with something to do that stands first has the main button. */
  const first = shown.find((home) => stepOf(home, user.sellerStatus))?.facts.id;
  const tabs = archived.length ? (
    <Tabs current={showsArchived ? ARCHIVED : HOMES} items={[{ href: HOMES, label: "Homes" }, { href: ARCHIVED, label: "Archived" }]} label="Your homes" />
  ) : null;

  const isOnHold = user.sellerStatus === "SUSPENDED";
  if (!homes.length && !isOnHold) return <Page width="wide"><div className="stack loose"><SellerAccessNote adding user={user} /><HomeStart title="Add your home" /></div></Page>;
  return (
    <Page
      actions={shown.length && !isOnHold ? <Link className="button secondary" href="/seller/properties/new">Add a home</Link> : null}
      description={full && !isOnHold ? fullText(full) : null}
      title="Your homes"
      width="wide"
    >
      <div className="stack loose">
        <LiveRefresh asOf={new Date().toISOString()} />
        <SellerAccessNote user={user} />
        {tabs}
        {shown.length ? (
          <HomeList
            homes={shown.map((home, index) => ({
              address: `${home.facts.name}, ${placeText(home.facts)}`,
              card: <HomeCard access={user.sellerStatus} home={home} isFirst={home.facts.id === first} key={home.facts.id} priority={index < 3} testing={testingMode() && hasRole(user, "ADMIN")} />,
              id: home.facts.id,
            }))}
          />
        ) : isOnHold ? <Empty icon="home" title="No homes here" /> : <HomeStart heading="h2" title="Add a home" />}
      </div>
    </Page>
  );
}

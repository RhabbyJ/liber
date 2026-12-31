import { notFound } from "next/navigation";
import { KeepCurrent } from "../../../../components/buyer/keep-current";
import { NothingSavedYet } from "../../../../components/saved/nothing-saved-yet";
import { A_PAGE, idsIn, mostIn } from "../../../../components/saved/saved-address";
import { ViewedBuyers } from "../../../../components/saved/viewed-buyers";
import { isApprovedSeller } from "../../../../server/authz";
import { viewedBuyers } from "../../../../server/buyers/saved";
import { homesToCompare, one, savedViewer, type Query } from "../../viewer";

export const metadata = { title: "Viewed buyers" };

export default async function ViewedBuyersPage({ searchParams }: { searchParams: Query }) {
  const { allowed, user } = await savedViewer("/saved/viewed");
  if (!allowed) return <NothingSavedYet user={user} />;
  // Only the visits of sellers are kept, not those of admins who look around.
  if (!isApprovedSeller(user)) notFound();
  const [asOf, query] = [new Date().toISOString(), await searchParams];
  const { home, homes } = await homesToCompare(user, one(query.home));
  const most = mostIn(one(query.most));
  const viewed = await viewedBuyers(user.id, { homeId: home?.id, most, through: idsIn(one(query.compare)) });
  return (
    <>
      <KeepCurrent asOf={asOf} deals={viewed.cards.flatMap(({ invited }) => invited)} />
      <ViewedBuyers {...viewed} asOf={asOf} homes={homes} view={{ home: home?.id, list: "viewed", most: most > A_PAGE ? most : undefined }} />
    </>
  );
}

import { KeepCurrent } from "../../../components/buyer/keep-current";
import { CompareBuyers } from "../../../components/saved/compare-buyers";
import { idsIn, listIn, MOST_COMPARED, sortIn } from "../../../components/saved/saved-address";
import { SellerAccessNote } from "../../../components/seller-access-note";
import { Page } from "../../../components/ui/page";
import { isApprovedSeller } from "../../../server/authz";
import { comparedBuyers } from "../../../server/buyers/saved";
import { homeStatuses } from "../../../server/homes/status";
import { homesToCompare, one, savedViewer, type Query } from "../viewer";

export const metadata = { title: "Compare buyers" };

export default async function ComparePage({ searchParams }: { searchParams: Query }) {
  const { allowed, user } = await savedViewer("/saved/compare");
  if (!allowed) return <Page title="Compare buyers"><SellerAccessNote user={user} /></Page>;
  const [asOf, query, selling] = [new Date().toISOString(), await searchParams, isApprovedSeller(user)];
  const ids = idsIn(one(query.ids)).slice(0, MOST_COMPARED);
  const { home, homes } = await homesToCompare(user, one(query.home));
  const [cards, statuses] = await Promise.all([
    comparedBuyers(user.id, ids, home?.id),
    home && !home.ready ? homeStatuses(user.id, [home.id]) : null,
  ]);
  // The heading is the comparison's own: the way back leads to the buyers who are still in it.
  return (
    <Page width="wide">
      <KeepCurrent asOf={asOf} deals={cards.flatMap(({ invited }) => invited)} />
      <CompareBuyers
        cards={cards}
        from={selling ? { list: listIn(one(query.from)), sort: sortIn(one(query.sort)) } : {}}
        home={home && { city: home.city, id: home.id }}
        homes={homes}
        read={ids}
        selling={selling}
        status={(home && statuses?.get(home.id)) ?? null}
      />
    </Page>
  );
}

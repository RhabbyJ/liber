import { KeepCurrent } from "../../../../components/buyer/keep-current";
import { HiddenBuyers } from "../../../../components/saved/hidden-buyers";
import { A_PAGE, mostIn } from "../../../../components/saved/saved-address";
import { SellerAccessNote } from "../../../../components/seller-access-note";
import { hiddenBuyers } from "../../../../server/buyers/saved";
import { one, savedViewer, type Query } from "../../viewer";

export const metadata = { title: "Hidden buyers" };

export default async function HiddenBuyersPage({ searchParams }: { searchParams: Query }) {
  const { allowed, user } = await savedViewer("/saved/hidden");
  if (!allowed) return <SellerAccessNote user={user} />;
  const [asOf, most] = [new Date().toISOString(), mostIn(one((await searchParams).most))];
  const hidden = await hiddenBuyers(user.id, most);
  return (
    <>
      <KeepCurrent asOf={asOf} />
      <HiddenBuyers {...hidden} asOf={asOf} more={hidden.ids.length > most ? `/saved/hidden?most=${most + A_PAGE}` : null} />
    </>
  );
}

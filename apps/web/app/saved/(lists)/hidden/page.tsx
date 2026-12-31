import { KeepCurrent } from "../../../../components/buyer/keep-current";
import { HiddenBuyers } from "../../../../components/saved/hidden-buyers";
import { NothingSavedYet } from "../../../../components/saved/nothing-saved-yet";
import { A_PAGE, mostIn } from "../../../../components/saved/saved-address";
import { hiddenBuyers } from "../../../../server/buyers/saved";
import { one, savedViewer, type Query } from "../../viewer";

export const metadata = { title: "Hidden buyers" };

export default async function HiddenBuyersPage({ searchParams }: { searchParams: Query }) {
  const { allowed, user } = await savedViewer("/saved/hidden");
  if (!allowed) return <NothingSavedYet user={user} />;
  const [asOf, most] = [new Date().toISOString(), mostIn(one((await searchParams).most))];
  const hidden = await hiddenBuyers(user.id, most);
  return (
    <>
      <KeepCurrent asOf={asOf} />
      <HiddenBuyers {...hidden} asOf={asOf} more={hidden.ids.length > most ? `/saved/hidden?most=${most + A_PAGE}` : null} />
    </>
  );
}

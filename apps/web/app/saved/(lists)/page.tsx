import { KeepCurrent } from "../../../components/buyer/keep-current";
import { NothingSavedYet } from "../../../components/saved/nothing-saved-yet";
import { A_PAGE, idsIn, mostIn, sortIn } from "../../../components/saved/saved-address";
import { SavedBuyers } from "../../../components/saved/saved-buyers";
import { isApprovedSeller } from "../../../server/authz";
import { savedBuyers } from "../../../server/buyers/saved";
import { homesToCompare, one, savedViewer, type Query } from "../viewer";

export const metadata = { title: "Saved buyers" };

export default async function SavedBuyersPage({ searchParams }: { searchParams: Query }) {
  const { allowed, user } = await savedViewer("/saved");
  if (!allowed) return <NothingSavedYet user={user} />;
  const [asOf, query] = [new Date().toISOString(), await searchParams];
  const { home, homes } = await homesToCompare(user, one(query.home));
  const [most, sort] = [mostIn(one(query.most)), sortIn(one(query.sort))];
  const saved = await savedBuyers(user.id, { homeId: home?.id, most, sort, through: idsIn(one(query.compare)) });
  return (
    <>
      <KeepCurrent asOf={asOf} deals={saved.cards.flatMap(({ invited }) => invited)} />
      <SavedBuyers {...saved} asOf={asOf} homes={homes} selling={isApprovedSeller(user)} view={{ home: home?.id, most: most > A_PAGE ? most : undefined, sort }} />
    </>
  );
}

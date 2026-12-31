import { NothingSavedYet } from "../../../../components/saved/nothing-saved-yet";
import { SavedSearches } from "../../../../components/search/saved-searches";
import { savedSearches } from "../../../../server/search/saved-searches";
import { savedViewer } from "../../viewer";

export const metadata = { title: "Saved searches" };

export default async function SavedSearchesPage() {
  const { allowed, user } = await savedViewer("/saved/searches");
  if (!allowed) return <NothingSavedYet user={user} />;
  return <SavedSearches searches={await savedSearches(user.id)} />;
}

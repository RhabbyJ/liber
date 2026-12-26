import { useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { idsIn, savedHref, type SavedView } from "./saved-address";

/** What a list of buyers keeps in its address: its order, how many are shown, and who is chosen for a comparison. */
export function useListAddress(view: SavedView) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [shown, show] = useOptimistic(view);
  // Not read from the address on every render: while a buyer is open over the page, the address is the buyer's.
  const address = useSearchParams();
  const [chosen, setChosen] = useState(() => idsIn(address.get("compare")));

  function go(next: SavedView, ids = chosen) {
    start(() => {
      show(next);
      router.replace(savedHref(next, ids), { scroll: false });
    });
  }
  function choose(ids: string[]) {
    setChosen(ids);
    // Another order that is still on its way would be lost with the address alone.
    if (waiting) go(shown, ids); else history.replaceState(null, "", savedHref(view, ids));
  }
  return { choose, chosen, go, shown, view, waiting };
}

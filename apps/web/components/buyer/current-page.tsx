"use client";

import { useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useFreshPage } from "../../lib/fresh-page";
import { currentPerson, PERSON_HEADER } from "../../lib/whose-tab";
import type { BuyerPage, PageHome } from "../../server/buyers/buyer-page";
import { NotAvailable } from "./buyer-notice";
import { rememberHome } from "./last-home";

/** `home`: the one of the seller's homes that everything compares with. */
type Current = { choose: (id: string) => void; home: PageHome | null; page: BuyerPage };
const Context = createContext<Current | null>(null);
/** Whichever the server read last: answers can arrive in another order. */
const later = (one: BuyerPage, other: BuyerPage) => (one.asOf > other.asOf ? one : other);

/**
 * A buyer's page as it was read last. While it is open it shows by itself what changes: a wish, an answer, a time that
 * is up, a home that is ready, or a buyer who is gone. Everything on it is drawn from here, so no two parts disagree.
 */
export function CurrentPage({ children, page }: { children: ReactNode; page: BuyerPage }) {
  const { buyer: { id: buyerId }, homeId } = page;
  const [read, setRead] = useState(page);
  const [gone, setGone] = useState(false);
  const newest = later(read, page);
  // The home in the address wins, also when it changes: Back brings the page out of the router's memory, as it was before
  // somebody chose one, and the form over this page goes on with another.
  const asked = useSearchParams().get("home");
  const isOne = newest.homes.some(({ facts }) => facts.id === asked);
  const [chosen, setChosen] = useState(isOne ? asked : homeId);
  const [before, setBefore] = useState(asked);
  if (asked !== before) {
    setBefore(asked);
    if (isOne) setChosen(asked);
  }

  const choose = useCallback((next: string) => {
    setChosen(next);
    // In the address too, so that a reload, the invite and the next buyer start with the same home.
    const address = new URL(location.href);
    address.searchParams.set("home", next);
    history.replaceState(null, "", address);
    rememberHome(next);
  }, []);
  useEffect(() => { if (asked && asked === chosen) rememberHome(asked); }, [asked, chosen]);

  useFreshPage({
    asOf: newest.asOf,
    // By itself and not with router.refresh(): after Back to a buyer over the map, Next.js no longer knows which page
    // lies below, and a refresh would load the whole site anew.
    read: async () => {
      // "manual": whoever was logged out meanwhile would get the login page, and learns it from the next thing they do.
      const response = await fetch(`/buyers/${buyerId}/current`, { cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() }, redirect: "manual" }).catch(() => null);
      if (response?.ok) {
        const next = await response.json() as BuyerPage;
        // This visit counts by now. What was new when it began stays new until it is over.
        setRead((last) => {
          const { updatedAt, was } = next.updatedAt ? next : last;
          return { ...later(next, last), updatedAt, was };
        });
      }
      if (response?.ok || response?.status === 404) setGone(!response.ok);
    },
    until: [...newest.deals.flatMap(({ state }) => (state.kind === "waiting" ? [state.replyBy] : [])), ...(newest.noneLeft?.nextAt ? [newest.noneLeft.nextAt] : [])].sort()[0],
  });

  if (gone) return <NotAvailable />;
  return <Context value={{ choose, home: newest.homes.find(({ facts }) => facts.id === chosen) ?? newest.homes[0] ?? null, page: newest }}>{children}</Context>;
}

export function useCurrentPage() {
  const current = useContext(Context);
  if (!current) throw new Error("Only inside <CurrentPage>.");
  return current;
}

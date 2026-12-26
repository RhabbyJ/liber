"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { firstName } from "../../lib/person";
import { rememberTrail } from "../../lib/search-trail";
import type { HomeStatus } from "../../server/homes/status";
import { makeReady, notReadyText } from "../buyer/invite-offer";
import { rememberHome } from "../buyer/last-home";
import { useAway, useMarksSince, withSince } from "../buyer/marks";
import { matchHeadline } from "../home/match-list";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Alert, Empty } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { toast } from "../ui/toast";
import { HomeChoice, type HomeOption } from "./choice";
import styles from "./compare-buyers.module.css";
import { compareRows } from "./compare-rows";
import { CompareTable } from "./compare-table";
import { sameNames } from "./same-names";
import { compareHref, idsIn, MOST_COMPARED, savedHref, type SavedView } from "./saved-address";

const HERE = "/saved/compare";

/** Two to four buyers side by side. What they agree on steps back, what sets them apart stands out. */
export function CompareBuyers({ cards, from, home, homes, read, selling, status }: {
  /** Whoever of them is looking now. */
  cards: BuyerCardFacts[];
  /** The list they were chosen on. */
  from: Pick<SavedView, "list" | "sort">;
  /** The home they are compared with. */
  home?: { city: string | null; id: string };
  homes: HomeOption[];
  /** The buyers the page was read for. */
  read: string[];
  selling: boolean;
  /** Where that home stands, while nobody can be invited to it. */
  status: HomeStatus | null;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [homeId, showHome] = useOptimistic(home?.id);
  // It starts with the address, and from then on the address follows: while a buyer is open over the page, it is the buyer's.
  const address = useSearchParams();
  const asked = { ids: idsIn(address.get("ids")).slice(0, MOST_COMPARED), only: address.has("only") };
  const [chosen, setChosen] = useState(asked.ids);
  const [only, setOnly] = useState(asked.only);
  // Whoever is hidden from here on leaves the comparison and its address, and is back in both with the Undo of that.
  const isAway = useAway();
  const cardOf = (id: string) => cards.find((card) => card.id === id);
  const ids = chosen.filter((id) => !isAway(id, cardOf(id)?.changedAt));
  const href = compareHref(ids, { ...from, home: homeId, only });
  const behind = usePathname() === HERE && !waiting && (asked.ids.join() !== ids.join() || asked.only !== only);
  // Whoever is back after the page was read without them is still on the server.
  const isRead = ids.every((id) => read.includes(id));
  useEffect(() => {
    if (!behind) return;
    if (isRead) history.replaceState(null, "", href); else start(() => router.replace(href, { scroll: false }));
  }, [behind, href, isRead, router]);

  // A note can be written on the page of a buyer who lies over this one.
  const since = useMarksSince();
  const buyers = ids.flatMap((id) => { const card = cardOf(id); return card ? [withSince(card, since.get(id))] : []; });
  const missing = ids.some((id) => read.includes(id) && !cardOf(id));
  const several = buyers.length > 1;
  const rows = compareRows(buyers, home);
  const shown = only && several ? rows.filter(({ differs }) => differs) : rows;
  const step = home ? makeReady(home.id, status, href) : null;
  const twice = sameNames(buyers.map(({ person }) => person));

  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  function choose(id: string) {
    rememberHome(id);
    start(() => {
      showHome(id);
      router.replace(compareHref(ids, { ...from, home: id, only }), { scroll: false });
    });
  }
  function takeOut(id: string) {
    const [before, buyer] = [chosen, buyers.find((one) => one.id === id)!];
    setChosen(before.filter((one) => one !== id));
    toast(`${firstName(buyer.person)} taken out`, { label: "Undo", onClick: () => bringBack(before) }, "compare");
  }
  /** By then somebody may have gone on to another page. */
  function bringBack(before: string[]) {
    if (open.current) setChosen(before); else router.push(compareHref(before, { ...from, home: homeId, only }));
  }

  const list = savedHref({ ...from, home: homeId }, buyers.map(({ id }) => id));
  return (
    <>
      <Link className="back-link" href={list}><Icon name="chevron-left" size={20} />{from.list === "viewed" ? "Viewed" : "Saved"}</Link>
      <header className="page-head"><div className="page-head-text"><h1>Compare buyers</h1></div></header>
      {!buyers.length ? (
        <Empty actions={<Link className="button" href="/">Find buyers</Link>} icon="heart" title="Nobody to compare">
          {missing ? "Whoever you chose isn't looking right now." : `Choose two to four of the buyers you ${from.list === "viewed" ? "opened" : "saved"}.`}
        </Empty>
      ) : (
        <div className={styles.compare}>
          {missing || !several ? (
            <Alert action={several ? undefined : <Link className="button secondary sm" href={list}>Choose buyers</Link>} tone={missing ? "wait" : undefined}>
              {missing ? "Somebody you chose isn't looking right now. " : null}{several ? null : "Choose at least one more to compare."}
            </Alert>
          ) : null}
          {homes.length > 1 || several ? (
            <div className={styles.top}>
              <HomeChoice home={homeId} homes={homes} onChange={choose} />
              {several ? (
                <label className={styles.only}>
                  <input checked={only} className="switch" onChange={() => setOnly(!only)} role="switch" type="checkbox" />Only differences
                </label>
              ) : null}
            </div>
          ) : null}
          {selling && !homes.length ? (
            <Alert action={<Link className="button secondary sm" href={`/seller/properties/new?next=${encodeURIComponent(href)}`}>Add your home</Link>}>
              Add your home to see how it fits. Once we&apos;ve checked that it&apos;s yours to sell, you can invite them.
            </Alert>
          ) : null}
          {status ? <Alert action={step ? <Link className="button secondary sm" href={step.href}>{step.label}</Link> : undefined} tone="wait">{notReadyText(status, "them").text}</Alert> : null}
          <CompareTable
            caption="What these buyers look for"
            columns={buyers.map((buyer) => ({
              action: homeId ? <Invite buyer={buyer} homeId={homeId} ready={!status} /> : null,
              href: `/buyers/${buyer.id}${homeId ? `?home=${homeId}` : ""}`,
              id: buyer.id,
              name: buyer.person.name,
              note: twice.has(buyer.person.name) ? buyer.person.code : undefined,
              picture: <Avatar person={buyer.person} size={32} />,
            }))}
            onOpen={() => rememberTrail({ href, ids: buyers.map(({ id }) => id), label: "Comparison" })}
            onTakeOut={takeOut}
            rows={shown}
            sum={home ? { cells: buyers.map(({ match }) => ({ text: matchHeadline(match ?? []) || "Open to any home" })), differs: true, key: "fit", label: "How it fits" } : undefined}
            waiting={waiting}
          />
          {!shown.length ? <p className="soft">They look for the same.</p> : null}
        </div>
      )}
    </>
  );
}

/** One thing to do for each buyer: go on with what is open for this home, or invite. */
function Invite({ buyer: { id, invited, person }, homeId, ready }: { buyer: BuyerCardFacts; homeId: string; ready: boolean }) {
  const name = firstName(person);
  const deal = invited.find((one) => one.homeId === homeId);
  if (deal && deal.state.kind !== "ended") {
    const [words, label] = deal.state.kind === "waiting" ? ["See invite", `See invite to ${name}`] : ["Open chat", `Open chat with ${name}`];
    return <Link aria-label={label} className="button secondary sm" href={deal.href}>{words}</Link>;
  }
  if (!ready) return null;
  const again = deal ? " again" : "";
  return <PanelLink aria-label={`Invite ${name}${again}`} className="button secondary sm" href={`/seller/invite/${id}?home=${homeId}`}>Invite{again}</PanelLink>;
}

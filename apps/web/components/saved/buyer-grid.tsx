"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { countOf, number } from "../../lib/format";
import { rememberTrail } from "../../lib/search-trail";
import type { GoneBuyer } from "../../server/buyers/saved";
import { PictureCredit } from "../buyer/area-picture";
import { rememberHome } from "../buyer/last-home";
import { useMarksSince, withSince } from "../buyer/marks";
import { Icon } from "../icon";
import { BuyerCard } from "../search/buyer-card";
import { useRefreshBelow } from "../ui/overlay";
import styles from "./buyer-grid.module.css";
import { Choice, HomeChoice, type HomeOption } from "./choice";
import { CompareBar } from "./compare-bar";
import { findsBuyer } from "./find-buyer";
import { GoneList } from "./gone-list";
import { A_PAGE, MOST_COMPARED, savedHref } from "./saved-address";
import type { useListAddress } from "./use-list-address";
import { useReach } from "./use-reach";
import { useRefocus } from "./use-refocus";

const SORTS = [{ label: "Saved last", value: "saved" }, { label: "Highest budget", value: "budget" }] as const;
const BY_FIT = { label: "Best fit", value: "fit" } as const;

/** Cards one opens one after the other, two to four of them chosen for a comparison, and below them whoever is not looking now. */
export function BuyerGrid({ address: { choose, chosen, go, shown, view, waiting }, count, gone, groups, homes, ids, selling }: {
  address: ReturnType<typeof useListAddress>;
  /** How many there are, in words. */
  count: string;
  gone: GoneBuyer[];
  /** One after the other, each with its heading. */
  groups: { cards: BuyerCardFacts[]; title?: string }[];
  /** The seller's homes, one of which the buyers are compared with. */
  homes: HomeOption[];
  /** Everybody on the list, also those whose cards are still on the server. */
  ids: string[];
  selling: boolean;
}) {
  const refresh = useRefreshBelow();
  const viewed = view.list === "viewed";
  const cards = useMemo(() => groups.flatMap((group) => group.cards), [groups]);
  // What is looked for stays in this window: neither a name nor a note belongs into an address.
  const [typed, setTyped] = useState("");
  const asked = useDeferredValue(typed).trim();
  const since = useMarksSince();
  const found = useMemo(() => {
    if (!asked) return { gone, groups, here: cards.map(({ id }) => id) };
    const finds = findsBuyer(asked);
    const some = groups.map((group) => ({ ...group, cards: group.cards.filter((card) => finds(withSince(card, since.get(card.id)))) })).filter((group) => group.cards.length);
    return { gone: gone.filter((one) => finds(withSince(one, since.get(one.id)))), groups: some, here: some.flatMap((group) => group.cards.map(({ id }) => id)) };
  }, [asked, cards, gone, groups, since]);
  const { here } = found;
  const isAll = cards.length >= ids.length;
  const { list, showingMore } = useRefocus<HTMLDivElement>(here);
  useReach(ids, cards.length, (id, most) => { showingMore(id); go({ ...view, most }); });
  const compared = chosen.flatMap((id) => cards.find((card) => card.id === id) ?? []);
  // Everybody on the screen was taken off the list, and there are more.
  const emptied = !cards.length && ids.length > 0;
  useEffect(() => { if (emptied) refresh(); }, [emptied, refresh]);

  function chooseInBar(next: string[]) {
    choose(next);
    // The bar goes with the last one, and the keyboard goes on at the box that brings them back.
    const byKeyboard = document.activeElement?.matches(":focus-visible");
    if (!next.length && byKeyboard) list.ref.current?.querySelector<HTMLElement>(`[data-id="${compared[0].id}"] input`)?.focus();
  }

  return (
    <>
      {ids.length + gone.length > A_PAGE || typed ? (
        <div className={`input-group ${styles.find}`}>
          <Icon name="search" size={20} />
          <input
            aria-label="Find by name or note"
            autoComplete="off"
            className="input"
            enterKeyHint="search"
            onChange={({ target }) => setTyped(target.value)}
            // Whoever is not on the page yet can only be found once they are.
            onFocus={() => { if (!isAll) go({ ...view, most: ids.length }); }}
            placeholder="Find by name or note"
            type="search"
            value={typed}
          />
        </div>
      ) : null}
      <span aria-live="polite" className="visually-hidden">{asked && isAll ? `${number(here.length + found.gone.length)} found` : ""}</span>
      {cards.length ? (
        <>
          <div className={styles.head}>
            <strong>{asked ? `${number(here.length)} of ${countOf(ids.length, "buyer")}` : count}</strong>
            <div className={styles.choices}>
              <HomeChoice home={shown.home} homes={homes} onChange={(home) => { rememberHome(home); go({ ...shown, home }); }} />
              {!viewed && ids.length > 1 ? (
                <Choice label="Sort by" onChange={(sort) => go({ ...shown, sort: sort === "saved" ? undefined : sort })} options={homes.length ? [...SORTS, BY_FIT] : [...SORTS]} value={shown.sort ?? "saved"} />
              ) : null}
            </div>
          </div>
          <div
            {...list}
            aria-busy={waiting}
            className={styles.groups}
            onClickCapture={() => rememberTrail({ href: savedHref(view, chosen), ids: asked ? here : [...here, ...ids.filter((id) => !here.includes(id))], label: viewed ? "Viewed" : "Saved" })}
          >
            {found.groups.map(({ cards: some, title }) => (
              <section key={title ?? ""}>
                {title ? <h2 className={styles.title}>{title}</h2> : null}
                <ul className={styles.grid}>
                  {some.map((card) => {
                    const isChosen = chosen.includes(card.id);
                    return (
                      <li data-id={card.id} key={card.id}>
                        <BuyerCard card={card} href={`/buyers/${card.id}${view.home ? `?home=${view.home}` : ""}`} selling={selling} />
                        {ids.length > 1 ? (
                          <label className={styles.choose}>
                            <input
                              checked={isChosen}
                              disabled={!isChosen && compared.length >= MOST_COMPARED}
                              onChange={() => choose(isChosen ? chosen.filter((id) => id !== card.id) : [...compared.map(({ id }) => id), card.id])}
                              type="checkbox"
                            />
                            <span>Compare<span className="visually-hidden"> {card.person.name}</span></span>
                          </label>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          {asked && isAll && !here.length ? <p className="soft">{found.gone.length ? "Nobody who is looking right now matches." : "Nobody here matches."}</p> : null}
        </>
      ) : null}
      {cards.length && !isAll && !asked ? (
        <div className={styles.more}>
          <button className="button secondary" data-busy={waiting ? "" : undefined} onClick={() => { showingMore(); go({ ...view, most: cards.length + A_PAGE }); }} type="button">Show more</button>
        </div>
      ) : null}
      {here.length ? <PictureCredit /> : null}
      <GoneList alone={!here.length} buyers={found.gone} from={viewed ? "VIEWED" : "SAVED"} />
      {compared.length ? <CompareBar buyers={compared} onChange={chooseInBar} view={view} /> : null}
    </>
  );
}

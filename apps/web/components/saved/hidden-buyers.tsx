"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { countOf } from "../../lib/format";
import { areasText } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import { rememberTrail } from "../../lib/search-trail";
import type { GoneBuyer, HiddenBuyer } from "../../server/buyers/saved";
import { BuyerLine } from "../buyer/buyer-line";
import { markBuyer, useMarks, type Since } from "../buyer/marks";
import { Empty } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { GoneList } from "./gone-list";
import styles from "./hidden-buyers.module.css";
import { useMembers } from "./use-members";
import { useReach } from "./use-reach";
import { useRefocus } from "./use-refocus";

const isHidden = ({ hidden }: Since) => hidden;

/** The buyers somebody took out of their results, and the way back for each. */
export function HiddenBuyers({ asOf, buyers, gone, ids, more }: {
  /** When the server read them. */
  asOf: string;
  buyers: HiddenBuyer[];
  gone: GoneBuyer[];
  /** Everybody on the list, also those who are still on the server. */
  ids: string[];
  /** Where the rest is, when these are not all. */
  more: string | null;
}) {
  const router = useRouter();
  const isOn = useMembers(isHidden, { asOf, cards: buyers, gone, ids });
  const { here, left, notLooking } = useMemo(() => (
    { here: buyers.filter(({ id }) => isOn(id)), left: ids.filter(isOn), notLooking: gone.filter(({ id }) => isOn(id)) }
  ), [buyers, gone, ids, isOn]);
  const { list, showingMore } = useRefocus<HTMLUListElement>(useMemo(() => here.map(({ id }) => id), [here]));
  useReach(ids, buyers.length, (id, most) => { showingMore(id); router.replace(`/saved/hidden?most=${most}`, { scroll: false }); });

  if (!left.length && !notLooking.length) {
    return <Empty icon="eye-off" title="Nobody hidden">When a buyer doesn&apos;t fit, hide them from the menu on their card. You can bring them back from here.</Empty>;
  }
  return (
    <>
      <div className={`stack ${styles.list}`}>
        <p className="soft">{countOf(left.length + notLooking.length, "buyer")} you won&apos;t see in your results.</p>
        {here.length ? (
          <ul {...list} className="rows" onClickCapture={() => rememberTrail({ href: "/saved/hidden", ids: left, label: "Hidden" })}>
            {here.map((buyer) => <HiddenRow buyer={buyer} key={buyer.id} />)}
          </ul>
        ) : null}
        {more ? <div><Link className="button secondary" href={more} onClick={() => showingMore()} replace scroll={false}>Show more</Link></div> : null}
      </div>
      <GoneList alone={!left.length} buyers={notLooking} from="HIDDEN" />
    </>
  );
}

function HiddenRow({ buyer }: { buyer: HiddenBuyer }) {
  const { note } = useMarks(buyer.id, buyer);
  const name = firstName(buyer.person);
  return (
    <li className={`row ${styles.row}`} data-id={buyer.id}>
      <PanelLink className={styles.open} href={`/buyers/${buyer.id}`}><span className="visually-hidden">Open {buyer.person.name}</span></PanelLink>
      <BuyerLine buyer={buyer}>
        <span className="meta">{areasText(buyer.wishes.areas)}</span>
        {note ? <p className={`soft ${styles.note}`}><span className="visually-hidden">Your note: </span>{note}</p> : null}
      </BuyerLine>
      <button aria-label={`Show ${name} again`} className="button secondary sm" onClick={() => markBuyer({ hidden: true, id: buyer.id, name }, "NONE")} type="button">Show again</button>
    </li>
  );
}

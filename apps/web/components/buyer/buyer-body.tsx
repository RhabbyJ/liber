"use client";

import { firstName } from "../../lib/person";
import { BuyerActions } from "./buyer-actions";
import { BuyerBar } from "./buyer-bar";
import styles from "./buyer-page.module.css";
import { BuyerView } from "./buyer-view";
import { useCurrentPage } from "./current-page";
import { Fit, OtherWishes } from "./fit";
import { InviteBar, InviteCard } from "./invite-card";
import { openDeals } from "./invite-offer";
import { Mine } from "./mine";
import { Note } from "./note";
import { SimilarBuyers } from "./similar";

/** Who the buyer is, what they look for, how a home of the seller fits, and the way to an invite. */
export function BuyerBody() {
  const { page: { asOf, buyer, deals, desk, listed, marks, selling, updatedAt } } = useCurrentPage();
  const who = { buyerProfileId: buyer.id, name: firstName(buyer.person) };
  // Somebody who paused is only known through what is still open with them.
  const [open] = openDeals(deals);
  return (
    <>
      <BuyerBar id={buyer.id}>
        <BuyerActions
          {...who}
          asOf={asOf}
          blockTarget={!listed && open ? { conversationId: open.conversationId } : { buyerProfileId: buyer.id }}
          desk={desk}
          marks={marks}
          selling={selling}
          updatedAt={updatedAt}
        />
      </BuyerBar>
      <BuyerView
        away={!listed}
        buyer={buyer}
        className={styles.columns}
        end={<SimilarBuyers />}
        level={1}
        looksFor={<OtherWishes buyer={buyer} />}
        mine={<Mine />}
      >
        <aside className={styles.rail}>
          {selling ? <InviteCard {...who} /> : null}
          <div className={`card ${styles.note}`}><Note {...who} marks={marks} /></div>
        </aside>
        {selling ? <Fit /> : null}
      </BuyerView>
      {selling ? <InviteBar {...who} /> : null}
    </>
  );
}

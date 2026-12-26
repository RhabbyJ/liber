"use client";

import { labelOf, TIMELINES } from "@liber/validators";
import Link from "next/link";
import type { ReactNode } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { dealWords } from "../../lib/deal-text";
import { areasText, budgetText, homeTypesText, wishCounts } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import type { PreviewFacts } from "../../lib/search-answer";
import { fitText } from "../../lib/search-text";
import { Badges } from "../buyer/badges";
import { hideBuyer, useMarks } from "../buyer/marks";
import { SaveButton } from "../buyer/save-button";
import { activeText, visitWord } from "../buyer/words";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { Status } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { Popover } from "../ui/popover";
import styles from "./buyer-card.module.css";

/**
 * A buyer in a list. The whole card opens the buyer; the heart and the menu lie on top of it. `href` may name the home
 * the card compares with (`?home=…`), and the invite then starts with that home.
 */
export function BuyerCard({ card, href, opened = false, selling = true }: {
  card: BuyerCardFacts;
  href: string;
  /** In a list of buyers somebody opened, "Viewed" on every card would say nothing. */
  opened?: boolean;
  /** False for an admin who only looks: there is nothing to invite with. */
  selling?: boolean;
}) {
  const { badges, id, invited, person, timeline, wishes } = card;
  const { note, saved, viewedAt } = useMarks(id, card);
  const name = firstName(person);
  const homeId = new URLSearchParams(href.split("?")[1]).get("home");
  const deal = invited.find((one) => one.homeId === homeId) ?? invited[0];
  const word = visitWord({ ...card, viewedAt });
  // Compared with a few filters, everybody in the list fits: only what somebody misses is worth a line.
  const fit = card.match && fitText(card.match);
  const showsFit = fit && (homeId !== null || !fit.fits);
  // Without a home in the address, whatever is going on belongs here.
  const isHere = !homeId || deal?.homeId === homeId;
  return (
    <article className={styles.card}>
      <div className={styles.person}>
        <Avatar person={person} size={48} />
        <div className={styles.who}>
          <PanelLink className={`${styles.open} ${styles.name}`} href={href}>
            {person.name}<span className="visually-hidden">, {budgetText(wishes)}</span>
          </PanelLink>
          <span className={styles.lately}>
            {word && (word.news || !opened) ? word.news ? <Status tone="good">{word.text}</Status> : <span>{word.text}</span> : null}
            <span>{activeText(card.activeAt)}</span>
          </span>
        </div>
        <div className={styles.actions}>
          <SaveButton buyerProfileId={id} changedAt={card.changedAt} name={name} saved={card.saved} />
          <Popover
            align="end"
            className="menu"
            label={`More about ${name}`}
            role="menu"
            trigger={(props) => <button {...props} aria-label={`More about ${name}`} className="icon-button"><Icon name="more" size={22} /></button>}
          >
            {(close) => (
              <>
                {!selling ? null : deal && deal.state.kind !== "ended" && isHere ? (
                  <Link className="menu-item" href={deal.href} role="menuitem"><Icon name="message" size={20} />Open chat</Link>
                ) : (
                  <PanelLink className="menu-item" href={`/seller/invite/${id}${homeId ? `?home=${homeId}` : ""}`} role="menuitem"><Icon name="send" size={20} />{deal && isHere ? "Invite again" : "Invite"}</PanelLink>
                )}
                <button className="menu-item" onClick={() => { close(); hideBuyer(id, { name, saved }); }} role="menuitem" type="button"><Icon name="eye-off" size={20} />Hide</button>
              </>
            )}
          </Popover>
        </div>
      </div>
      <CardWishes wishes={wishes}>
        {showsFit ? <span className={styles.fit} data-fits={fit.fits ? "" : undefined} data-mild={fit.mild ? "" : undefined}><Icon name={fit.fits ? "check" : fit.mild ? "minus" : "info"} size={18} />{fit.text}</span> : null}
      </CardWishes>
      {badges.length || timeline ? (
        <div className={styles.foot}>
          <Badges badges={badges} financing={card.financing} />
          {timeline ? <span className={styles.when}><Icon name="clock" size={18} />{labelOf(TIMELINES, timeline)}</span> : null}
        </div>
      ) : null}
      {note ? <p className={styles.note}><Icon name="pencil" size={16} /><span><span className="visually-hidden">Your note: </span>{note}</span></p> : null}
      {deal ? <Invited deal={deal} isHere={isHere} more={invited.length - 1} /> : null}
    </article>
  );
}

/** What somebody wants, written like a home on Zillow: the money first, then the counts, then where. */
export function CardWishes({ children, wishes }: { children?: ReactNode; wishes: PreviewFacts["wishes"] }) {
  return (
    <div className={styles.wishes}>
      <strong className={styles.budget}>{budgetText(wishes)}</strong>
      <Counts parts={wishCounts(wishes)} />
      <span className={styles.wish}><Icon name="home" size={18} />{homeTypesText(wishes.homeTypes)}</span>
      <span className={styles.wish}><Icon name="map-pin" size={18} />{areasText(wishes.areas)}</span>
      {children}
    </div>
  );
}

/** What is going on already, or what came of it. `isHere`: with the home this card is about, so its name can stay away. */
function Invited({ deal: { homeName, state }, isHere, more }: { deal: BuyerCardFacts["invited"][number]; isHere: boolean; more: number }) {
  const { label, tone } = dealWords(state, "SELLER");
  const text = state.kind === "open" ? `${label}${isHere ? "" : ` about ${homeName}`}`
    : state.kind === "ended" ? `${label}${isHere ? "" : `${state.interestedAt ? " in" : ""} ${homeName}`}`
      : isHere ? `Invited · ${label}` : `Invited to ${homeName}`;
  return (
    <span className={styles.invited}>
      <Status tone={tone === "info" ? undefined : tone}>{text}</Status>
      {more > 0 ? <span className="meta">{more} more {more === 1 ? "home" : "homes"}</span> : null}
    </span>
  );
}

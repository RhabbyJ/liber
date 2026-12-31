"use client";

import { labelOf, TIMELINES } from "@liber/validators";
import Link from "next/link";
import type { ReactNode } from "react";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { dealWords } from "../../lib/deal-text";
import { budgetText } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import type { PreviewFacts } from "../../lib/search-answer";
import { fitText } from "../../lib/search-text";
import { AreaPicture } from "../buyer/area-picture";
import { Badges } from "../buyer/badges";
import { hideBuyer, useMarks } from "../buyer/marks";
import { SaveButton } from "../buyer/save-button";
import { newsWord, sizeCounts, wantText, type AskedArea } from "../buyer/words";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { Status } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { Popover } from "../ui/popover";
import styles from "./buyer-card.module.css";

/**
 * A buyer in a list, built like a home on Zillow: the picture shows where, and below it stand the budget, the size, what and
 * where in one line, and who. The whole card opens the buyer; the heart and the menu lie on top of it. `href` may name the home
 * the card compares with (`?home=…`), and the invite then starts with that home.
 */
export function BuyerCard({ asked, card, href, selling = true }: {
  /** The place that was searched, so that the card can say why somebody is there who named a larger one. */
  asked?: AskedArea | null;
  card: BuyerCardFacts;
  href: string;
  /** False for an admin who only looks: there is nothing to invite with. */
  selling?: boolean;
}) {
  const { badges, id, invited, person, timeline, wishes } = card;
  const { note, saved, viewedAt } = useMarks(id, card);
  const name = firstName(person);
  const homeId = new URLSearchParams(href.split("?")[1]).get("home");
  const deal = invited.find((one) => one.homeId === homeId) ?? invited[0];
  const news = newsWord({ ...card, viewedAt });
  // Compared with a few filters, everybody in the list fits: only what somebody misses is worth a line.
  const fit = card.match && fitText(card.match);
  const showsFit = fit && (homeId !== null || !fit.fits);
  // Without a home in the address, whatever is going on belongs here.
  const isHere = !homeId || deal?.homeId === homeId;
  return (
    <article className={styles.card}>
      <CardPicture areas={wishes.areas}>
        {news ? <Status tone="good">{news}</Status> : null}
        <Badges badges={badges} financing={card.financing} />
      </CardPicture>
      <div className={styles.body}>
        <CardWishes asked={asked} wishes={wishes} />
        {showsFit ? <span className={styles.fit} data-fits={fit.fits ? "" : undefined} data-mild={fit.mild ? "" : undefined}><Icon name={fit.fits ? "check" : fit.mild ? "minus" : "info"} size={18} />{fit.text}</span> : null}
        <div className={styles.person}>
          <Avatar person={person} size={30} />
          <div className={styles.who}>
            <PanelLink className={`${styles.open} ${styles.name}`} href={href}>
              {person.name}<span className="visually-hidden">, {budgetText(wishes)}</span>
            </PanelLink>
            {timeline ? <span className={styles.when}><Icon name="clock" size={16} />{labelOf(TIMELINES, timeline)}</span> : null}
          </div>
        </div>
        {note ? <p className={styles.note}><Icon name="pencil" size={16} /><span><span className="visually-hidden">Your note: </span>{note}</span></p> : null}
        {deal ? <Invited deal={deal} isHere={isHere} more={invited.length - 1} /> : null}
      </div>
      <div className={styles.actions}>
        <SaveButton buyerProfileId={id} changedAt={card.changedAt} name={name} onPicture saved={card.saved} />
        <div className={styles.menu}>
          <Popover
            align="end"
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
    </article>
  );
}

/** `children`: what stands on it, white labels as on Zillow's photos. */
export function CardPicture({ areas, children }: { areas: PreviewFacts["wishes"]["areas"]; children: ReactNode }) {
  return <div className={styles.picture}><AreaPicture areas={areas} /><div className={styles.labels}>{children}</div></div>;
}

/** What somebody wants, written like a home on Zillow: the money first, then the counts, then what and where. */
export function CardWishes({ asked, wishes }: { asked?: AskedArea | null; wishes: PreviewFacts["wishes"] }) {
  return (
    <>
      <strong className={styles.budget}>{budgetText(wishes)}</strong>
      <Counts parts={sizeCounts(wishes)} />
      <span className={styles.want}>{wantText(wishes, asked)}</span>
    </>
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

"use client";

import { INVITE_HOURS } from "@liber/validators";
import Link from "next/link";
import { useRef } from "react";
import { dealWords, type DealState } from "../../lib/deal-text";
import { endTime } from "../../lib/format";
import { noneLeftText, saidNo } from "../../lib/invite-next";
import { missText } from "../../lib/match";
import { FitBar, matchHeadline } from "../home/match-list";
import { Status } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { PlansLink } from "../plans/plans-link";
import { useCurrentPage } from "./current-page";
import { HomePicker } from "./home-picker";
import styles from "./invite-card.module.css";
import { beforeText, inviteOffer, makeReady, notReadyText, otherDeals, otherHome, type InviteOffer } from "./invite-offer";

type Buyer = { buyerProfileId: string; name: string };

/** The way to an invite, or what stands in its way: which home, how it fits, and one button. */
export function InviteCard({ buyerProfileId, name }: Buyer) {
  const { choose, home, page } = useCurrentPage();
  const picker = useRef<HTMLDivElement>(null);
  const offer = inviteOffer(page, home);
  const better = offer.kind === "invite" ? otherHome(page, home) : null;
  const others = otherDeals(page.deals, home?.facts.id ?? null);
  const price = home?.lines.find(({ key }) => key === "budget");
  const over = price && missText(price);
  return (
    <section aria-label={`Invite ${name}`} className="card">
      {home ? (
        <div className="stack tight" ref={picker}>
          <span className="field-label">Your home</span>
          <HomePicker />
        </div>
      ) : null}
      {home?.lines.length ? (
        <div className={styles.fit}>
          <strong>{matchHeadline(home.lines)}</strong>
          <FitBar lines={home.lines} />
          {over ? <p className="soft">{over}</p> : null}
          {better ? (
            <button
              className="link"
              onClick={() => {
                choose(better.facts.id);
                // This line is gone now, and the choice above it says which home it is.
                setTimeout(() => picker.current?.querySelector("button")?.focus());
              }}
              type="button"
            >
              {better.facts.name} {matchHeadline(better.lines).replace(/^F/, "f")}
            </button>
          ) : null}
        </div>
      ) : null}
      <Offer name={name} offer={offer} />
      <div className={styles.action}><Action buyerProfileId={buyerProfileId} homeId={home?.facts.id} name={name} offer={offer} /></div>
      {offer.kind !== "invite" ? null
        : page.idCheck ? <p className="meta">Your first invite needs an ID check{page.idCheck.price ? `, ${page.idCheck.price} once` : ""}.</p>
          : offer.before ? null : <p className={`meta ${styles.action}`}>{name} has {INVITE_HOURS} hours to reply.</p>}
      {others.length ? (
        <div className={styles.others}>
          <span className="meta">Your other homes</span>
          <ul>
            {others.map(({ conversationId, homeId, homeName, state }) => (
              <li key={homeId}><Link className="link" href={`/messages/${conversationId}`}>{homeName}</Link><State state={state} /></li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** The same button in the bar at the bottom of a phone, with the home it is about. */
export function InviteBar({ buyerProfileId, name }: Buyer) {
  const { home, page } = useCurrentPage();
  const offer = inviteOffer(page, home);
  if (offer.kind === "away" || (offer.kind === "not-ready" && !notReadyText(offer.status, name).action)) return null;
  return (
    <div className="action-bar">
      {home ? (
        <div className={styles.about}>
          <strong>{home.facts.name}</strong>
          <span className={`meta ${styles.parts}`}>{matchHeadline(home.lines).split(/(?=, )/).map((part) => <span key={part}>{part}</span>)}</span>
        </div>
      ) : null}
      <Action buyerProfileId={buyerProfileId} homeId={home?.facts.id} name={name} offer={offer} tight={name.length > 12} />
    </div>
  );
}

function State({ state }: { state: DealState }) {
  const { label, tone } = dealWords(state, "SELLER");
  return <Status tone={tone === "info" ? undefined : tone}>{label}</Status>;
}

function Offer({ name, offer }: { name: string; offer: InviteOffer }) {
  switch (offer.kind) {
    case "add-home":
      return <div className="stack tight"><h2 className={styles.title}>Invite {name} to your home</h2><p className="soft">Add your home to see how it fits. Once we&apos;ve checked that it&apos;s yours to sell, you can invite {name}.</p></div>;
    case "open": {
      const { state } = offer.deal;
      return (
        <div className={styles.open}>
          <State state={state} />
          <p className="soft">
            {state.kind === "waiting" ? `${name} has until ${endTime(state.replyBy)} to reply.`
              : state.kind === "open" ? `You and ${name} are talking about this home.` : dealWords(state, "SELLER").sentence}
          </p>
        </div>
      );
    }
    case "away": return <p className="soft">{name} isn&apos;t looking right now, so you can&apos;t send a new invite.</p>;
    case "not-ready": return <p className="soft">{notReadyText(offer.status, name).text}</p>;
    case "none-left": return <div className="stack tight"><p className="soft" id="none-left">{noneLeftText(offer.limit)}</p>{offer.limit.days > 1 ? <p><PlansLink /></p> : null}</div>;
    case "invite": return offer.before ? <p className="soft">{beforeText(offer.before, name)}</p> : null;
  }
}

/** `tight`: without the name, which would push the home beside the button out of the bar. */
function Action({ buyerProfileId, homeId, name, offer, tight }: Buyer & { homeId?: string; offer: InviteOffer; tight?: boolean }) {
  const here = `/buyers/${buyerProfileId}`;
  switch (offer.kind) {
    case "add-home": return <Link className="button block" href={`/seller/properties/new?next=${encodeURIComponent(here)}`}>Add your home</Link>;
    case "open": {
      const { conversationId, state } = offer.deal;
      // Until the buyer has answered there is nothing to do there.
      const waits = state.kind === "waiting";
      return <Link className={`button block${waits ? " secondary" : ""}`} href={`/messages/${conversationId}`}>{waits ? "See your invite" : "Open chat"}</Link>;
    }
    case "away": return null;
    case "not-ready": {
      const step = homeId ? makeReady(homeId, offer.status, `${here}?home=${homeId}`) : null;
      return step ? <Link className="button block" href={step.href}>{step.label}</Link> : null;
    }
    case "none-left": return <button aria-describedby="none-left" className="button block" disabled type="button">{tight ? "Invite" : `Invite ${name}`}</button>;
    case "invite": {
      // Writing again to somebody who said no is possible, but it is not what the page recommends.
      const quiet = offer.before && saidNo(offer.before);
      return <PanelLink className={`button block${quiet ? " secondary" : ""}`} href={`/seller/invite/${buyerProfileId}?home=${homeId}`}>{offer.before ? "Invite again" : tight ? "Invite" : `Invite ${name}`}</PanelLink>;
    }
  }
}


"use client";

import Link from "next/link";
import { endTime, money } from "../../lib/format";
import { firstName } from "../../lib/person";
import { HomeLine } from "../home/home-line";
import { StartLoi } from "../loi/start-loi";
import { Avatar } from "../ui/avatar";
import { PanelLink } from "../ui/panel-link";
import type { Chat } from "./chat";
import styles from "./details.module.css";
import { heldWords, nextTour, openProposal, profileHref } from "./next-step";
import { TourCard } from "./tour-card";

/** What a chat is about: the person, the home, the tour and the letter. Beside it, or in a dialog, which closes when somebody goes on from here (`onGo`). */
export function Details({ chat, now, onGo, onTimes, onTour }: { chat: Chat; now: Date; onGo?: () => void; onTimes: () => void; onTour: () => void }) {
  const { home, homeHref, id, letter, mayStartLetter, person, role, tours } = chat;
  const agreed = nextTour(tours, now);
  const proposal = openProposal(tours, now);
  const profile = profileHref(chat);
  const held = chat.state.kind === "hold" ? heldWords(chat, now) : null;
  return (
    <div className={styles.details}>
      <div className={styles.person}>
        <Avatar person={person} size={72} />
        <h2>{person.name}</h2>
        <p className="meta">{role === "BUYER" ? "Seller" : "Buyer"}</p>
        {profile ? <PanelLink className="link" href={profile} onClick={onGo}>View profile</PanelLink> : null}
      </div>
      <section className={styles.section}>
        <h3>Home</h3>
        <Link className={styles.home} href={homeHref} onClick={onGo}><HomeLine home={home} /></Link>
      </section>
      {agreed || proposal ? (
        <section className={styles.section}>
          <div className={`spread ${styles.head}`}><h3>Tour</h3><Link className="link" href="/tours" onClick={onGo}>All tours</Link></div>
          {agreed ? <TourCard bare chat={chat} now={now} onTimes={onTimes} tour={agreed} /> : null}
          {proposal ? (
            <p>
              {proposal.by === "me" ? "You" : firstName(person)} suggested {proposal.slots.length === 1 ? "a time" : `${proposal.slots.length} times`}.{" "}
              <button className="link" onClick={onTour} type="button">Show</button>
            </p>
          ) : null}
        </section>
      ) : null}
      {letter || mayStartLetter ? (
        <section className={styles.section}>
          <h3>Letter of intent (LOI)</h3>
          {letter ? (
            <>
              <div>
                {letter.price ? <strong>{money(letter.price)}</strong> : null}
                <p className="meta">{letter.label}{letter.deadline ? ` by ${endTime(letter.deadline)}` : ""}</p>
                {held ? <p className="meta">{held}</p> : null}
              </div>
              <Link className="button secondary sm" href={letter.href} onClick={onGo}>Open LOI</Link>
            </>
          ) : (
            <>
              <p className="meta">It tells {firstName(person)} your terms. It is not an offer or a contract.</p>
              <StartLoi className="button secondary sm" conversationId={id} />
            </>
          )}
        </section>
      ) : null}
      <section className={styles.section}>
        <h3>Good to know</h3>
        <p className="meta">
          Keep messages about the property, viewing logistics, timing, and legitimate purchase-readiness questions. Do not ask about protected personal
          characteristics. This conversation is not an offer, contract, escrow instruction, or payment request.
        </p>
      </section>
    </div>
  );
}

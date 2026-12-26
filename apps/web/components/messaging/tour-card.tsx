"use client";

import { systemLine } from "../../lib/deal-text";
import { dateTime } from "../../lib/format";
import { firstName } from "../../lib/person";
import { lengthText, tourState, tourWhen, type Tour } from "../../lib/tour-times";
import type { Chat } from "./chat";
import { keepFocus } from "./focus";
import { HELD_TOUR, nextTour } from "./next-step";
import { OwnTime } from "./own-time";
import { answerTour } from "./sync";
import { Directions, suggested, TourSteps, TourTimes } from "./tour-actions";
import actions from "./tour-actions.module.css";
import styles from "./tour-card.module.css";
import { useZone } from "./use-clock";

type Props = {
  chat: Chat;
  now: Date;
  /** Opens the dialog that proposes times. */
  onTimes: () => void;
  tour: Tour;
};

/**
 * Times to choose from, the tour both agreed on, or the one that was called off, with everything one can do about it now.
 * `bare`: without a frame, where a dialog or a panel is around it.
 */
export function TourCard({ bare, ...props }: Props & { bare?: boolean }) {
  const state = tourState(props.tour, props.now);
  const Shown = state === "CONFIRMED" ? Agreed : state === "CANCELLED" ? CalledOff : Proposal;
  return <div className={styles.card} data-bare={bare ? "" : undefined}><Shown {...props} /></div>;
}

/** What came of it is in the chat a moment later, so only a problem needs words. */
const answering = ({ chat, tour }: Props) => ({ onAnswer: (change: Parameters<typeof answerTour>[2]) => answerTour(chat.id, tour.id, change), onDone: keepFocus });

function Proposal(props: Props) {
  const { chat, now, tour } = props;
  const zone = useZone();
  /** The tour that stands until one of these times is accepted. */
  const before = nextTour(chat.tours, now)?.startsAt;
  return (
    <>
      <div className={styles.head}>
        <strong>{suggested(chat, tour, now)} for {before ? "your" : "a"} tour</strong>
        <span className="meta">{lengthText(tour.minutes)}{before ? `, instead of ${tourWhen(before, now, zone)}` : ` at ${chat.home.name}`}</span>
      </div>
      <TourTimes {...props} {...answering(props)}>{tour.by === "me" ? <span className="meta">Waiting for {firstName(chat.person)}</span> : null}</TourTimes>
    </>
  );
}

function Agreed(props: Props) {
  const { chat, tour } = props;
  const { home } = chat;
  return (
    <>
      <div className={styles.head}>
        <strong>Tour {dateTime(tour.startsAt!)}</strong>
        <OwnTime at={tour.startsAt!} />
        <span className="meta">{lengthText(tour.minutes)} at {[home.address ?? home.name, home.city].filter(Boolean).join(", ")}</span>
        {chat.state.kind === "hold" ? <span>{HELD_TOUR}</span> : null}
      </div>
      <TourSteps {...props} {...answering(props)}><Directions chat={chat} /></TourSteps>
    </>
  );
}

function CalledOff({ chat, onTimes, tour }: Props) {
  return (
    <>
      <div className={styles.head}>
        <s><strong>Tour {dateTime(tour.startsAt!)}</strong></s>
        <span>{systemLine("TOUR_CANCELLED", tour.decidedBy === "me" ? "you" : firstName(chat.person))}</span>
      </div>
      <div className={actions.links}><button className="link" onClick={onTimes} type="button">Suggest another time</button></div>
    </>
  );
}

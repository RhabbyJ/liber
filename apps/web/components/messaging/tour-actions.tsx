"use client";

import { useState, type ReactNode } from "react";
import type { ActionResult } from "../../lib/action-result";
import { dateTime } from "../../lib/format";
import { directionsHref } from "../../lib/home-map";
import { firstName } from "../../lib/person";
import { tourWhen, type Tour, type TourSlot } from "../../lib/tour-times";
import { ConfirmButton } from "../ui/confirm-button";
import { toastRefusal } from "../ui/toast";
import type { Chat } from "./chat";
import { nextTour, stateNow } from "./next-step";
import { OwnTime } from "./own-time";
import type { Problem } from "./request";
import type { TourChange } from "./sync";
import styles from "./tour-actions.module.css";
import { useZone } from "./use-clock";

// What one can do about a tour, the same in the chat and on the page with all of them.

/** "Maya suggested times", "You suggested a new time" */
export function suggested({ person, tours }: Pick<Chat, "person" | "tours">, { by, slots }: Tour, now: Date) {
  const again = nextTour(tours, now) !== undefined;
  return `${by === "me" ? "You" : firstName(person)} suggested ${slots.length === 1 ? (again ? "a new time" : "a time") : again ? "new times" : "times"}`;
}

/** Who only suggested a time must not go there yet. */
const notYet = ({ person }: Chat, { slots }: Tour) => `Not confirmed until ${firstName(person)} ${slots.length === 1 ? "agrees" : "picks one"}.`;

type Props = {
  chat: Chat;
  /** What stands first in the line of links. */
  children?: ReactNode;
  now: Date;
  /** Sends what the reader decided. Says why it did not work, or nothing. */
  onAnswer: (change: TourChange) => Promise<Problem | null>;
  /** What was pressed can be gone now. */
  onDone?: () => void;
  /** Opens the dialog that proposes times. */
  onTimes: () => void;
  tour: Tour;
};

/** The times of a proposal, to choose from for whoever got them. */
export function TourTimes({ chat, now, onAnswer, onDone, onTimes, tour }: Omit<Props, "children">) {
  const [pressed, setPressed] = useState<string | null>(null);
  const open = stateNow(chat.state, now).kind === "open";
  const mine = tour.by === "me";
  const one = tour.slots.length === 1;
  const past = ({ at }: TourSlot) => new Date(at) <= now;

  async function answer(key: string, change: TourChange) {
    if (pressed) return;
    setPressed(key);
    const problem = await onAnswer(change);
    if (problem) toastRefusal(problem);
    setPressed(null);
    onDone?.();
  }

  return (
    <>
      <ul className={styles.times}>
        {tour.slots.map((slot) => (mine || !open ? (
          <li className={styles.time} data-past={past(slot) ? "" : undefined} key={slot.at}><When slot={slot} /></li>
        ) : (
          <li data-time={past(slot) ? undefined : dateTime(slot.at)} key={slot.at}>
            <button
              aria-disabled={pressed ? true : undefined}
              className={`button secondary block ${styles.time}`}
              data-busy={pressed === slot.at ? "" : undefined}
              data-past={past(slot) ? "" : undefined}
              disabled={past(slot)}
              onClick={() => void answer(slot.at, { answer: "confirm", at: slot.at })}
              type="button"
            >
              <When slot={slot} />
            </button>
          </li>
        )))}
      </ul>
      {open && mine ? <p className="meta">{notYet(chat, tour)}</p> : null}
      {!open ? null : mine ? (
        <div className={styles.links}>
          <button aria-label={`Change the times for ${chat.home.name}`} className="link" onClick={onTimes} type="button">Change</button>
          <button aria-disabled={pressed ? true : undefined} aria-label={`Take back the times for ${chat.home.name}`} className="link" onClick={() => void answer("cancel", { answer: "cancel" })} type="button">Take back</button>
        </div>
      ) : (
        <div className={styles.links}>
          <button className="link" onClick={onTimes} type="button">{one ? "Suggest another time" : "Suggest other times"}</button>
          <button aria-disabled={pressed ? true : undefined} className="link" data-quiet="" onClick={() => void answer("decline", { answer: "decline" })} type="button">
            {one ? "This doesn't work" : "None of these work"}
          </button>
        </div>
      )}
    </>
  );
}

function When({ slot: { at, clash } }: { slot: TourSlot }) {
  return (
    <>
      <span>{dateTime(at)}</span>
      <OwnTime at={at} />
      {clash ? <small data-tone="wait">Overlaps with your {clash}</small> : null}
    </>
  );
}

/** Everything one can do about a tour both agreed on. Once it has begun, there is only the way there. */
export function TourSteps({ chat, children, now, onAnswer, onDone, onTimes, tour }: Props) {
  const at = tour.startsAt!;
  const zone = useZone();
  /** Two tours on one page, and "Cancel" is not the way out here: read out, each button names its tour. */
  const about = `the tour of ${chat.home.name}, ${dateTime(at)}`;

  async function cancel(): Promise<ActionResult> {
    const problem = await onAnswer({ answer: "cancel" });
    // This can have gone meanwhile, and the dialog with it. Then nobody hears that it worked.
    if (!problem) onDone?.();
    return problem ? { ...problem, ok: false } : { ok: true };
  }

  if (new Date(at) <= now) return children ? <div className={styles.links}>{children}</div> : null;
  return (
    <div className={styles.links}>
      {children}
      <a aria-label={`Add to calendar: ${about}`} className="link" download href={`/api/conversations/${chat.id}/tours/${tour.id}/calendar`}>Add to calendar</a>
      {/* Where the line is too short, these two go on to the next one together. */}
      <span className={styles.pair}>
        {stateNow(chat.state, now).kind === "open" ? <button aria-label={`Change ${about}`} className="link" onClick={onTimes} type="button">Change</button> : null}
        <ConfirmButton action={cancel} cancel="Keep it" className="link" confirm="Cancel tour" label={<>Cancel<span className="visually-hidden"> {about}</span></>} onSuccess={onDone} title="Cancel this tour?">
          <p>{firstName(chat.person)} is told that you won&apos;t meet {tourWhen(at, now, zone)}. You can agree on another time afterwards.</p>
        </ConfirmButton>
      </span>
    </div>
  );
}

/** The way there, for a buyer who may see the home as it is today. Null where there is none to show. */
export const wayTo = ({ home, role }: Chat) => (role === "BUYER" && !home.isPast ? directionsHref(home) : null);

export function Directions({ chat, className = "link" }: { chat: Chat; className?: string }) {
  const href = wayTo(chat);
  return href ? <a aria-label={`Get directions to ${chat.home.name}`} className={className} href={href} rel="noreferrer" target="_blank">Get directions</a> : null;
}

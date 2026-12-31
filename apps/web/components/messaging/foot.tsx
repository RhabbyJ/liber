"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { dealWords, type DealEnd } from "../../lib/deal-text";
import { dateTime, endTime } from "../../lib/format";
import { nextStepLink } from "../../lib/invite-next";
import { firstName } from "../../lib/person";
import { buyersHref } from "../../lib/property-steps";
import { isOff, type Tour } from "../../lib/tour-times";
import { endConversation } from "../../server/messaging/actions";
import { DeclineInvite, WithdrawInvite } from "../invites/end-invite";
import { RemindButton } from "../invites/sent-actions";
import { StillInterested } from "../invites/still-interested";
import { StartLoi } from "../loi/start-loi";
import { ConfirmButton } from "../ui/confirm-button";
import { PanelLink } from "../ui/panel-link";
import type { Chat, Thread } from "./chat";
import { dayInText, dayTitle, timeOf } from "./clock";
import { Composer } from "./composer";
import { copyText } from "./copy";
import { keepFocus } from "./focus";
import styles from "./foot.module.css";
import { heldWords, nextStep, stateNow, whyClosed } from "./next-step";
import { dropDraft } from "./outbox";
import { useMessages, type ThreadState } from "./state";
import { afterForm } from "./sync";

/** The home is off the list with it, so there is nobody to find for it. */
const AWAY: DealEnd[] = ["HOME_ARCHIVED_BY_YOU", "HOME_SOLD_BY_YOU", "SOLD"];

/**
 * The bottom of a chat: the box to write in, or why there is none and what can be done instead. It doesn't wait for the
 * messages (`thread`), because people type as soon as they have opened a chat.
 */
export function Foot({ chat, now, onTimes, thread, tours, zone }: { chat: Chat; now: Date; onTimes: () => void; thread?: ThreadState; tours: Record<string, Tour>; zone: string }) {
  const { answered, home, id, inviteId, person, profileId, role } = chat;
  const name = firstName(person);
  const state = stateNow(chat.state, now);
  /** What was pressed can be gone now, also where the state is the same as before. */
  const again = () => void afterForm(id).then(keepFocus);

  // What somebody has just pressed or written in is gone with the state it belonged to, whoever changed it.
  const shown = useRef(state.kind);
  useEffect(() => {
    if (shown.current !== state.kind) keepFocus();
    shown.current = state.kind;
  }, [state.kind]);
  // Its time ran out while it was open here. Only the server knows what can be done next.
  const isOver = state.kind !== chat.state.kind;
  useEffect(() => { if (isOver) void afterForm(id); }, [id, isOver]);

  switch (state.kind) {
    case "open": return (
      <footer className={styles.foot}>
        <Toured chat={chat} now={now} onEnd={again} onTimes={onTimes} />
        <Composer chat={chat} key="composer" now={now} onTimes={onTimes} />
      </footer>
    );
    case "waiting": {
      const until = endTime(state.replyBy);
      if (role === "BUYER") {
        return (
          <footer className={styles.foot}>
            <div className={styles.reply}>
              <p><strong>Reply by {until}.</strong> Your first message accepts the invite.</p>
              <DeclineInvite className="link alone" inviteId={inviteId} name={name} onDone={again} />
            </div>
            <Composer chat={chat} key="composer" now={now} onTimes={onTimes} reply />
          </footer>
        );
      }
      const reminder = thread?.reminder;
      return (
        <footer className={styles.foot}>
          <div className={styles.closed}>
            <div>
              <p><strong>Waiting for {name} until {until}</strong></p>
              {/* A line in any case, so that nothing moves when it is known. */}
              <p className="meta">{thread ? aboutReminder(thread.reminder, name, now, zone) : "\u00a0"}</p>
            </div>
            {reminder && "at" in reminder ? <RemindButton at={reminder.at} inviteId={inviteId} name={name} onDone={again} /> : null}
            <WithdrawInvite className="link alone" inviteId={inviteId} name={name} onDone={again} />
          </div>
        </footer>
      );
    }
    case "hold": {
      const link = state.cause === "home" ? { href: `${chat.homeHref}#ownership`, label: "See this home" } : dealWords(state, role).link;
      const held = answered ? heldWords(chat, now) : null;
      return (
        <footer className={styles.foot}>
          <div className={styles.closed}>
            <div>
              <p>{whyClosed(chat, now)}</p>
              {held ? <p className="meta">{held}</p> : null}
            </div>
            {link ? <Link className="button secondary sm" href={link.href}>{link.label}</Link> : null}
            {/* A review takes nobody the no away. */}
            {answered ? null : role === "BUYER" ? <DeclineInvite className="link alone" inviteId={inviteId} name={name} onDone={again}>Decline invite</DeclineInvite>
              : <WithdrawInvite className="link alone" inviteId={inviteId} name={name} onDone={again} />}
            <Unsent id={id} />
          </div>
        </footer>
      );
    }
    case "ended": {
      const step = thread?.next;
      const next = (step === "AGAIN" || step === "OTHER_HOME") && profileId ? nextStepLink(step, { buyerProfileId: profileId, homeId: home.id }) : null;
      const goesOn = chat.blocked || state.reason === "SOLD" ? null
        : step === "FOUND" ? { href: "/buyer/invites", label: "See your invites", text: "Other sellers can still find you." }
          : step === "OFFLINE" ? { href: "/buyer/profile", label: "Open your profile", text: "Your profile isn't online, so nobody can invite you." } : null;
      // The line that says they agreed on it still stands above.
      const off = Object.values(tours).find((tour) => isOff(tour, now));
      const isAway = AWAY.includes(state.reason);
      return (
        <footer className={styles.foot}>
          <div className={styles.closed}>
            <div>
              <p>{whyClosed(chat, now)}</p>
              {off ? <p>The tour on {dateTime(off.startsAt!)} is off.</p> : null}
              <p className="meta">{dayTitle(state.at, now, zone)}, {timeOf(state.at, zone)}{goesOn ? `. ${goesOn.text}` : ""}</p>
            </div>
            {goesOn ? <Link className="button secondary sm" href={goesOn.href}>{goesOn.label}</Link> : null}
            {next ? <PanelLink className="button secondary sm" href={next.href}>{next.label}</PanelLink>
              : thread && role === "SELLER" && !home.isPast && !isAway ? <Link className="button secondary sm" href={buyersHref(home.id)}>Find other buyers</Link> : null}
            {step === "ASK" ? <StillInterested className="button secondary sm" inviteId={inviteId} onDone={again} /> : null}
            {chat.blocked ? <Link className="link alone" href="/account#blocked">Blocked people</Link> : null}
            <Unsent id={id} />
          </div>
        </footer>
      );
    }
  }
}

function aboutReminder(reminder: Thread["reminder"], name: string, now: Date, zone: string) {
  if (reminder && "sentAt" in reminder) return `You sent your reminder ${dayInText(reminder.sentAt, now, zone)}.`;
  return reminder && new Date(reminder.at) > now ? `You can send one reminder from ${endTime(reminder.at)}.` : `You can write once ${name} replies.`;
}

/** Somebody was writing when the box went away. */
function Unsent({ id }: { id: string }) {
  const draft = useMessages((state) => state.drafts[id]);
  if (!draft?.trim()) return null;
  return (
    <div className={styles.unsent}>
      <p className="soft"><b>Not sent:</b> <bdi>{draft}</bdi></p>
      <button className="link alone" onClick={() => void copyText(draft)} type="button">Copy</button>
      <button className="link alone" onClick={() => { dropDraft(id); keepFocus(); }} type="button">Delete</button>
    </div>
  );
}

/** Nobody but the two knows whether the tour took place. */
function Toured({ chat, now, onEnd, onTimes }: { chat: Chat; now: Date; onEnd: () => void; onTimes: () => void }) {
  const step = nextStep(chat, now);
  if (step?.kind !== "toured") return null;
  return (
    <div className={styles.toured}>
      <p>{step.text}</p>
      {chat.mayStartLetter ? <StartLoi className="button secondary sm" conversationId={chat.id} /> : null}
      {/* A seller who hears nothing goes on waiting. */}
      {chat.role === "BUYER" ? (
        <ConfirmButton action={endConversation} cancel="Keep it" className="link alone" confirm="End chat" fields={{ conversationId: chat.id }} label="Not for me" onSuccess={onEnd} title="Not the right home?">
          <p>{firstName(chat.person)} is told that the chat has ended, and neither of you can write here anymore. Only a new invite from {firstName(chat.person)} can start it again.</p>
        </ConfirmButton>
      ) : null}
      <button className="link alone" onClick={onTimes} type="button">It didn&apos;t happen</button>
    </div>
  );
}

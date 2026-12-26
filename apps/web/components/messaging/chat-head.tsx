"use client";

import Link from "next/link";
import type { Ref } from "react";
import { priceText } from "../../lib/home-text";
import { useLive } from "../../lib/live";
import { useDisconnected } from "../../lib/online";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { ToastList } from "../ui/toast";
import type { Chat } from "./chat";
import styles from "./chat-head.module.css";
import { ChatMenu } from "./chat-menu";
import { nextStep, stateNow, timesWords } from "./next-step";
import { newsBeside, useMessages } from "./state";
import { goToList, useOpenId } from "./where";

type Doors = {
  onDetails: () => void;
  onReport?: () => void;
  /** Opens the dialog that proposes times. */
  onTimes: () => void;
  /** Shows the tour both agreed on, or the times one of them suggested. */
  onTour: () => void;
};

/** For phones, where the list and the chat take turns. The number says in how many others something new is waiting. */
export function BackButton() {
  const id = useOpenId();
  const { unreadConversations } = useLive();
  // The number of the frame has them all, but for a moment also the one that was just opened.
  const news = useMessages((state) => newsBeside(state, id)) ?? unreadConversations;
  return (
    <button aria-label={`Back to all chats${news ? `, ${news} unread` : ""}`} className={`icon-button ${styles.back}`} onClick={goToList} type="button">
      <Icon name="arrow-left" size={24} />
      {news ? <span aria-hidden="true" className="count">{news > 99 ? "99+" : news}</span> : null}
    </button>
  );
}

export function ChatHead({ chat, name, now, onDetails, onReport, onTimes, onTour, zone }: { chat: Chat; name: Ref<HTMLHeadingElement>; now: Date; zone: string } & Doors) {
  const { home, homeHref, person } = chat;
  const isAway = useDisconnected(useMessages(({ reach }) => reach === "away"));
  return (
    <header className={styles.head}>
      <BackButton />
      <div className={styles.person}>
        <Avatar person={person} size={40} />
        <div className={styles.who}>
          <h1 ref={name} tabIndex={-1}>{person.name}</h1>
          {isAway ? <p data-away="">Reconnecting…</p> : <p>{home.name}</p>}
        </div>
        <button aria-haspopup="dialog" aria-label={`Details about ${person.name} and the home`} className={styles.open} onClick={onDetails} type="button" />
      </div>
      <Link aria-label={`${priceText(home)}, ${home.name}`} className={styles.home} href={homeHref}>
        <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="60px" /></span>
        <span className={styles.about}><strong>{priceText(home)}</strong><span>{home.name}</span></span>
      </Link>
      <Step chat={chat} now={now} onTimes={onTimes} onTour={onTour} zone={zone} />
      <ChatMenu chat={chat} onDetails={onDetails} onReport={onReport} />
      <ToastList />
    </header>
  );
}

/** The one thing to do next. What the box at the bottom says already is not repeated here. */
function Step({ chat, now, onTimes, onTour, zone }: { chat: Chat; now: Date; zone: string } & Pick<Doors, "onTimes" | "onTour">) {
  const step = nextStep(chat, now, zone);
  const go = <Icon className={styles.go} name="chevron-right" size={20} />;
  if (!step || step.kind === "toured") {
    if (stateNow(chat.state, now).kind !== "open") return null;
    return (
      // After a tour the line above the box to write in leads on.
      <div className={styles.step} data-optional={step ? "later" : "first"}>
        <button className="button sm" onClick={onTimes} type="button">
          <Icon name="calendar" size={18} />{timesWords(chat, now)}{go}
        </button>
      </div>
    );
  }
  switch (step.kind) {
    case "letter": {
      const { deadline, href, turn } = chat.letter!;
      return (
        <div className={styles.step}>
          <Link className="button sm" data-turn={turn === "you" ? "" : undefined} href={href}>
            <Icon name="doc" size={18} />{turn !== "you" ? "View LOI" : deadline ? "Answer LOI" : "Finish LOI"}{go}
          </Link>
        </div>
      );
    }
    case "pick":
    case "sent":
    case "tour":
      return (
        <div className={styles.step}>
          <button className="button sm" data-turn={step.kind === "pick" ? "" : undefined} onClick={onTour} type="button">
            <Icon name="calendar" size={18} />{step.text}{go}
          </button>
        </div>
      );
    default: return null;
  }
}

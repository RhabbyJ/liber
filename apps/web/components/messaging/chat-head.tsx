"use client";

import Link from "next/link";
import type { Ref } from "react";
import { priceText } from "../../lib/home-text";
import { useLive } from "../../lib/live";
import { useDisconnected } from "../../lib/online";
import { firstName } from "../../lib/person";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { StartLoi } from "../loi/start-loi";
import { Avatar } from "../ui/avatar";
import { ToastList } from "../ui/toast";
import type { Chat } from "./chat";
import styles from "./chat-head.module.css";
import { ChatMenu } from "./chat-menu";
import { nextSteps, stateNow, timesWords } from "./next-step";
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

/** What leads to the letter, by whose turn it is. Null once it has come to nothing and the reader can't begin again. */
function letterWords({ letter, person, role }: Chat) {
  const { deadline, label, over, state, tone, turn } = letter!;
  if (turn === "you") return deadline ? "Answer LOI" : "Finish LOI";
  if (turn === "them") return `LOI: waiting for ${firstName(person)}`;
  if (tone === "good") return label;
  if (!over) return "View LOI";
  return state === "expired" ? "Propose the LOI again" : role === "BUYER" ? "Start a new LOI" : null;
}

/**
 * The one thing to do next, and for a buyer who is in contact the way to a letter of intent. What the box at the bottom says
 * already is not repeated here.
 */
function Step({ chat, now, onTimes, onTour, zone }: { chat: Chat; now: Date; zone: string } & Pick<Doors, "onTimes" | "onTour">) {
  const [step, other] = nextSteps(chat, now, zone);
  const { letter, mayStartLetter } = chat;
  const isOpen = stateNow(chat.state, now).kind === "open";
  const go = <Icon className={styles.go} name="chevron-right" size={20} />;
  const toLetter = (words: string) => (
    <Link className="button sm" data-good={letter!.tone === "good" ? "" : undefined} data-turn={letter!.turn === "you" ? "" : undefined} href={letter!.href}>
      <Icon name="doc" size={18} /><span>{words}</span>{go}
    </Link>
  );
  // While a chat is on hold, its letter can be read all the same.
  if (!isOpen) return step?.kind === "hold" && letter ? <div className={styles.step}>{toLetter("View LOI")}</div> : null;

  const aboutLetter = step?.kind === "letter" ? letterWords(chat) : null;
  if (aboutLetter) return <div className={styles.step}>{toLetter(aboutLetter)}</div>;
  const isTour = step?.kind === "pick" || step?.kind === "sent" || step?.kind === "tour";
  // Beside a tour there is still the way to a letter somebody has to answer, that both agreed on, or that came to nothing.
  const beside = isTour && other?.kind === "letter" && letter?.turn !== "them" ? letterWords(chat) : null;
  /** Terms both agreed on are what everything is about now, and the tour is a part of it. */
  const isAgreed = beside && letter!.tone === "good";
  return (
    // After a tour the line above the box to write in leads on.
    <div className={styles.step} data-optional={isTour ? undefined : step?.kind === "toured" ? "later" : "first"}>
      {isAgreed ? toLetter(beside) : null}
      {isTour ? (
        <button className="button sm" data-turn={step.kind === "pick" ? "" : undefined} onClick={onTour} type="button">
          <Icon name="calendar" size={18} /><span>{step.kind === "sent" ? "Tour suggested" : step.text}</span>{go}
        </button>
      ) : <button className="button sm" onClick={onTimes} type="button"><Icon name="calendar" size={18} /><span>{timesWords(chat, now)}</span>{go}</button>}
      {beside && !isAgreed ? toLetter(beside) : null}
      {mayStartLetter && step?.kind !== "toured" ? <StartLoi className="button sm" conversationId={chat.id}><Icon name="doc" size={18} /><span>Write a letter of intent</span></StartLoi> : null}
    </div>
  );
}

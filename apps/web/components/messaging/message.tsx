"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { homeCounts, priceText, TEST_HOME } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import { needsLogin } from "../../lib/refusals";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Counts } from "../ui/fact-list";
import { WayOut } from "../ui/form";
import { Popover } from "../ui/popover";
import type { Bubble, Outgoing } from "./arrange";
import type { Chat, Line } from "./chat";
import { fullTime, timeOf } from "./clock";
import { copyText } from "./copy";
import { discard, sawFailed, sendAgain } from "./outbox";
import { isPassing } from "./request";
import styles from "./thread-lines.module.css";
import { useHold } from "./use-hold";

// What somebody wrote: one message, the invite a chat began with, and what could not be sent.

const flag = (is: unknown) => (is ? "" : undefined);

type Shown = {
  /** A search has led here. */
  found: boolean;
  now: Date;
  onReport: (line: Line) => void;
  /** Tapped, where no pointer can rest on it. */
  picked: boolean;
  /** Its menu can be reached with the Tab key; the arrow keys lead to the others. */
  reachable: boolean;
  zone: string;
};

/** `newest`: the reader's last one, the only one that says that it was sent. */
export function Message({ bubble, chatId, found, name, newest, now, onReport, picked, reachable, zone }: Shown & { bubble: Bubble; chatId: string; name: string; newest: boolean }) {
  const { at, begins, by, emoji, ends, follows, key, line, outgoing, text } = bubble;
  const failed = Boolean(outgoing?.error);
  const isFound = useBriefly(found);
  const mine = by === "me";
  const words = useId();
  return (
    <li
      className={styles.line} data-begins={flag(begins)} data-by={by} data-emoji={flag(emoji)} data-ends={flag(ends)} data-failed={flag(failed)} data-follows={flag(follows)}
      data-found={flag(isFound)} data-key={key} data-picked={flag(picked)} data-seq={line?.seq} title={fullTime(at, now, zone)}
    >
      <Words by={mine ? "You" : name} id={words} removed={line?.removed} text={text} />
      {line?.removed || (outgoing && !failed) ? null : (
        <MessageMenu
          about={words} align={mine ? "end" : "start"} onDelete={failed ? () => discard(chatId, outgoing!.clientId) : undefined} onReport={mine ? undefined : () => onReport(line!)} reachable={reachable}
          text={text}
        />
      )}
      {ends && !failed ? (
        <span className={styles.time}>
          {outgoing ? <><Icon name="clock" size={12} /><span className="visually-hidden">Sending</span></>
            : <>{newest ? <><Icon name="check" size={13} strokeWidth={2.2} /><span className="visually-hidden">Sent </span></> : null}<time dateTime={at}>{timeOf(at, zone)}</time></>}
        </span>
      ) : null}
    </li>
  );
}

/** So long the line that a search has led to stands out. */
const FOUND_MS = 2_000;
function useBriefly(is: boolean) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!is) return;
    const timer = setTimeout(() => setOver(true), FOUND_MS);
    return () => clearTimeout(timer);
  }, [is]);
  return is && !over;
}

/** A finger that rests on them opens the menu. The first letters of a text decide in which direction it runs, so nothing else stands in the same element. */
function Words({ by, id, removed, text }: { by: string; id: string; removed?: boolean; text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const hold = useHold(() => box.current?.parentElement?.querySelector<HTMLElement>("[data-message-menu]")?.click());
  return <div {...hold} className={styles.words} id={id} data-removed={flag(removed)} ref={box}><span className="visually-hidden">{by}: </span><p dir="auto">{text}</p></div>;
}

/** `about` is the id of the words it belongs to: all of them have the same name. */
function MessageMenu({ about, align, onDelete, onReport, reachable, text }: { about: string; align: "end" | "start"; onDelete?: () => void; onReport?: () => void; reachable: boolean; text: string }) {
  return (
    <Popover
      align={align} label="Message" role="menu" rootClassName={styles.tools}
      trigger={(props) => <button {...props} aria-describedby={about} aria-label="Message menu" className="icon-button" data-message-menu="" tabIndex={reachable ? 0 : -1}><Icon name="more" size={18} /></button>}
    >
      {(close) => (
        <>
          <button className="menu-item" onClick={() => { close(); void copyText(text); }} role="menuitem" type="button">Copy text</button>
          {onReport ? <button className="menu-item" onClick={() => { close(); onReport(); }} role="menuitem" type="button">Report</button> : null}
          {onDelete ? <button className="menu-item final" onClick={() => { close(); onDelete(); }} role="menuitem" type="button">Delete</button> : null}
        </>
      )}
    </Popover>
  );
}

export function moveBetweenMenus(event: KeyboardEvent<HTMLElement>) {
  const from = event.target as HTMLElement;
  if (event.defaultPrevented || !["ArrowDown", "ArrowUp"].includes(event.key) || !from.matches("[data-message-menu]")) return;
  const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-message-menu]"));
  event.preventDefault();
  all[all.indexOf(from) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
}

/** Below the last message that was not sent: why, and what can be done about all of them. */
export function NotSent({ chatId, failed }: { chatId: string; failed: Outgoing[] }) {
  const problem = failed[0]!.error!;
  const all = failed.length > 1 ? " all" : "";
  // From now on the other pages need not say it any more.
  useEffect(() => { if (document.visibilityState === "visible") sawFailed(chatId); });
  return (
    <li className={styles.failed} role="alert">
      <span>{["Not sent.", problem.message].filter(Boolean).join(" ")}</span>
      <WayOut code={problem.code} here />
      {needsLogin(problem.code) ? null : isPassing(problem)
        ? <button className="link" onClick={() => sendAgain(chatId)} type="button">Try again</button>
        : <button className="link" onClick={() => void copyText(failed.map(({ text }) => text).join("\n\n"))} type="button">Copy{all}</button>}
      <button className="link" onClick={() => discard(chatId)} type="button">Delete{all}</button>
    </li>
  );
}

/** The invite the chat began with: the home as a picture, then the seller's words. */
export function InviteLine({ chat: { home, homeHref, person }, found, line, now, onReport, picked, reachable, zone }: Shown & { chat: Chat; line: Line }) {
  const { at, by, id, seq, text } = line;
  const isFound = useBriefly(found);
  const mine = by === "me";
  const words = useId();
  return (
    <li className={styles.invite} data-by={by} data-seq={seq} title={fullTime(at, now, zone)}>
      <Link className={styles.home} href={homeHref}>
        {/* The small pictures keep their place when a home's photos are gone. One this large would only be empty. */}
        {home.isPast ? null : <span className={styles.photo}><HomePhotoView home={home} photo={home.photos[0]} priority sizes="300px" /></span>}
        <span className={styles.facts}>
          <strong>{priceText(home)}</strong>
          <Counts className="soft" parts={homeCounts(home)} />
          <span>{home.name}</span>
          {home.isTest ? <span className="meta">{TEST_HOME}</span> : null}
        </span>
      </Link>
      <div className={styles.line} data-by={by} data-ends="" data-found={flag(isFound)} data-key={id} data-picked={flag(picked)}>
        <Words by={mine ? "You" : firstName(person)} id={words} text={text} />
        <MessageMenu about={words} align={mine ? "end" : "start"} onReport={mine ? undefined : () => onReport(line)} reachable={reachable} text={text} />
        <span className={styles.time}><time dateTime={at}>{timeOf(at, zone)}</time></span>
      </div>
    </li>
  );
}

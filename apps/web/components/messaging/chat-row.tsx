"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { highlightSegments } from "../../lib/highlight";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Popover } from "../ui/popover";
import { toast } from "../ui/toast";
import type { Outgoing } from "./arrange";
import type { ChatRow as Row } from "./chat";
import { ChatChanges } from "./chat-changes";
import styles from "./chat-list.module.css";
import { fullTime, listTime } from "./clock";
import { nextSteps, stateNow } from "./next-step";
import { leaveLine, showLine, warm } from "./sync";
import { useHold } from "./use-hold";
import { goTo, hrefTo, instead } from "./where";

/** How long the pointer rests on a row before its chat is fetched ahead. */
const REST_MS = 100;

/** One chat in the list: who, about which home, what was said last, and what is waiting. */
export function ChatRow({ chat, draft, now, open, outgoing, q = "", zone }: {
  chat: Row;
  draft?: string;
  now: Date;
  open: boolean;
  /** The newest message that is not on the server yet. */
  outgoing?: Outgoing;
  /** What was searched for. */
  q?: string;
  zone: string;
}) {
  const { found, home, id, last, muted, person, unread } = chat;
  const ended = stateNow(chat.state, now).kind === "ended";
  // How a chat ended is its last line already. That a buyer is still interested is good news for the seller.
  const steps = nextSteps(chat, now, zone).filter(({ kind, tone }) => kind !== "ended" || chat.state.kind !== "ended" || tone === "good");
  const at = found?.at ?? outgoing?.at ?? last.at;
  const row = useRef<HTMLLIElement>(null);
  const hold = useHold(() => row.current?.querySelector<HTMLElement>("[data-row-menu]")?.click());
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resting.current), []);

  function show() {
    goTo(id);
    if (found) void showLine(id, found.seq).then((isThere) => { if (!isThere) toast("That message couldn't be loaded."); });
    else leaveLine();
  }

  return (
    <li data-open={open ? "" : undefined} ref={row}>
      <Link
        {...hold}
        aria-current={open ? "page" : undefined}
        className={styles.row}
        data-unread={unread ? "" : undefined}
        href={hrefTo(id)}
        onNavigate={instead(show)}
        onPointerDown={(event) => { warm(id); hold.onPointerDown(event); }}
        onPointerEnter={() => { resting.current = setTimeout(() => warm(id), REST_MS); }}
        onPointerLeave={() => clearTimeout(resting.current)}
        prefetch={false}
      >
        {/* A buyer tells chats apart by the home, a seller by the person. */}
        {chat.role === "SELLER" ? <Avatar person={person} size={48} /> : (
          <span className={styles.about}>
            {/* As high as it is wide, so a photo in landscape has to be wider than the box. */}
            <HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="80px" />
            <Avatar person={person} size={24} />
          </span>
        )}
        <span className={styles.text}>
          <span className={styles.top}>
            <strong><Marked q={q} text={person.name} /></strong>
            {muted ? <><Icon name="bell-off" size={16} /><span className="visually-hidden">Muted</span></> : null}
            <time dateTime={at} title={fullTime(at, now, zone)}>{listTime(at, now, zone)}</time>
          </span>
          <span className={styles.home}><Marked q={q} text={home.name} /></span>
          <span className={styles.said}>
            <span className={styles.last}>
              {found ? <Marked q={q} text={found.text} />
                : outgoing ? <>{outgoing.error ? <b data-tone="bad">Not sent: </b> : "You: "}<bdi>{outgoing.text}</bdi></>
                  : draft && !ended ? <><b data-tone="wait">Draft: </b><bdi>{draft}</bdi></>
                    : <>{last.you ? "You: " : ""}<bdi>{last.text}</bdi></>}
            </span>
            {unread && !muted ? <span className="count">{unread > 99 ? "99+" : unread}<span className="visually-hidden"> unread</span></span> : null}
          </span>
          {steps.length ? <span className={styles.steps}>{steps.map(({ kind, text, tone }) => <span data-tone={tone} key={kind}>{text}</span>)}</span> : null}
        </span>
      </Link>
      <Popover
        align="end" className="menu" label="Chat" role="menu" rootClassName={styles.tools}
        trigger={(props) => <button {...props} aria-label={`More about the chat with ${person.name} about ${home.name}`} className="icon-button" data-row-menu=""><Icon name="more" size={20} /></button>}
      >
        {(close) => <ChatChanges chat={chat} close={close} open={open} />}
      </Popover>
    </li>
  );
}

/** What people have written can run from right to left, and what stands around it must not. */
function Marked({ q, text }: { q: string; text: string }) {
  return <bdi>{q ? highlightSegments(text, q).map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : part.text)) : text}</bdi>;
}

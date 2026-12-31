"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { useKeyboard } from "../ui/place";
import type { ChatPage } from "./chat";
import { ChatList, ListSkeleton } from "./chat-list";
import styles from "./messenger.module.css";
import { enter } from "./outbox";
import { ChatSkeleton } from "./pane";
import { BY_PAGE, receivePage, useMessages } from "./state";
import { keepCurrent, readList } from "./sync";
import { useOpenId } from "./where";

/** What a page brought counts once. Whoever comes back to it later gets what is known by then, and it is read again. */
const used = new WeakSet<ChatPage>();

/**
 * The window of all chats: the list at the left, which stays, and beside it whatever is open. `start` is there for
 * somebody who has never had a chat, and takes the whole window until the first one begins.
 */
export function Messenger({ children, first, start }: { children: ReactNode; first: ChatPage | null; start?: ReactNode }) {
  const openId = useOpenId();
  const frame = useRef<HTMLDivElement>(null);
  const nobody = useMessages(({ chats }) => Object.keys(chats).length === 0);
  useKeyboard(frame);

  useLayoutEffect(() => {
    enter();
    if (!first || used.has(first)) void readList("all").catch(() => undefined);
    else {
      used.add(first);
      receivePage("all", first, BY_PAGE);
    }
  }, [first]);

  useEffect(() => keepCurrent(), []);

  if (start && nobody && !openId) return <div className={styles.start} data-fixed-page=""><h1>Messages</h1>{start}</div>;
  return <Frame list={<ChatList first={first} none={Boolean(start) && nobody} openId={openId} />} openId={openId} pane={children} ref={frame} />;
}

export function MessengerSkeleton() {
  const openId = useOpenId();
  return <Frame list={<ListSkeleton />} openId={openId} pane={openId ? <ChatSkeleton /> : null} />;
}

function Frame({ list, openId, pane, ref }: { list: ReactNode; openId?: string; pane: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <div className={styles.messenger} data-fixed-page={openId ? "" : "list"} data-immersive={openId ? "phone" : undefined} data-open={openId ? "" : undefined} ref={ref}>
      <div className={styles.list}>{list}</div>
      <div className={styles.pane}>{pane}</div>
    </div>
  );
}

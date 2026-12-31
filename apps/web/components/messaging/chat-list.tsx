"use client";

import { CHAT_TABS, type ChatTab } from "@liber/validators";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { countOf } from "../../lib/format";
import { touch } from "../../lib/touch";
import { Icon } from "../icon";
import { Empty, Skeleton } from "../ui/feedback";
import { Refusal, Segments } from "../ui/form";
import type { ChatPage, ChatRow as Row } from "./chat";
import styles from "./chat-list.module.css";
import { ChatRow } from "./chat-row";
import { endsOf } from "./next-step";
import type { Problem } from "./request";
import { rowsOf, useMessages, type ListState } from "./state";
import { readList, search, showTab } from "./sync";
import { useClock } from "./use-clock";
import { useOpenRowInView, useRowAfterChat, useSliding, useStillUnderPointer } from "./use-row-order";

/** All chats, newest first. It never leaves the page, so nothing in it moves when another one opens. `none`: there has never been one. */
export function ChatList({ first, none, openId }: { first: ChatPage | null; none: boolean; openId?: string }) {
  const [tab, setTab] = useState<ChatTab>("all");
  const [words, setWords] = useState("");
  const q = useSettled(words.trim());
  const head = useRef<HTMLElement>(null);
  const letters = useMessages((state) => state.letters) ?? first?.letters;
  const tours = useMessages((state) => state.tours) ?? first?.tours;
  const result = useMessages((state) => state.search);
  // The rows of the last word stay until the new answer is there. They are not what was found for this one.
  const isFound = result?.ready && !result.loading && !result.problem && result.q === words.trim();
  const heard = !isFound ? "" : result.found.length ? `${result.next ? "More than " : ""}${countOf(result.found.length, "chat")} found` : "Nothing found";
  // The open chat is what the page is about; without one it is this list.
  const Title = openId ? "h2" : "h1";

  useEffect(() => { void search(q); }, [q]);

  const inHead = (what: string) => head.current?.querySelector<HTMLElement>(what);
  function choose(next: ChatTab) {
    setTab(next);
    showTab(next);
  }

  return (
    <div className={styles.list}>
      <header className={styles.head} ref={head}>
        <div className={styles.title}>
          <Title>Messages</Title>
          {tours?.total ? <Link className="link" href="/tours">{tours.ahead ? countOf(tours.ahead, "tour") : "Tours"}</Link> : null}
          {letters?.total ? <Link className="link" href="/negotiations">{letters.open ? countOf(letters.open, "LOI") : "LOIs"}</Link> : null}
        </div>
        <div className={styles.search}>
          <Icon name="search" size={20} />
          <input
            aria-label="Search people, homes and messages"
            autoComplete="off"
            className="input"
            enterKeyHint="search"
            onChange={(event) => setWords(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && words) { event.preventDefault(); setWords(""); }
              // What was found is there already, under the keyboard of the phone.
              if (event.key === "Enter" && touch()) event.currentTarget.blur();
            }}
            placeholder="Search"
            type="search"
            value={words}
          />
          {words ? (
            <button aria-label="Clear search" className={`icon-button ${styles.clear}`} onClick={() => { setWords(""); inHead("input")?.focus(); }} type="button"><Icon name="close" size={18} /></button>
          ) : null}
        </div>
        {words.trim() ? null : <Segments block label="Show" onValue={(next) => choose(next as ChatTab)} options={CHAT_TABS.map(({ label, value }) => ({ label, value }))} value={tab} />}
      </header>
      <p aria-live="polite" className="visually-hidden">{heard}</p>
      {words.trim() ? <Found openId={openId} waiting={words.trim() !== q} />
        : <Tab first={first} key={tab} none={none} onArchived={() => { choose("archived"); inHead("[value=archived]")?.focus(); }} openId={openId} tab={tab} />}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className={styles.list}>
      <header className={styles.head}><h2>Messages</h2><Skeleton height={44} /><Skeleton height={44} /></header>
      <div className={styles.rows}><Waiting rows={7} /></div>
    </div>
  );
}

/** What was typed, once the typing pauses. Emptying the box counts at once. */
function useSettled(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? 250 : 0);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

function Tab({ first, none, onArchived, openId, tab }: { first: ChatPage | null; none: boolean; onArchived: () => void; openId?: string; tab: ChatTab }) {
  const chats = useMessages((state) => state.chats);
  const lists = useMessages((state) => state.lists);
  const outbox = useMessages((state) => state.outbox);
  const list = lists[tab];
  // What the page brought is only needed until the store has it, and for the picture the server draws.
  const brought = tab === "all" && !list.ready ? first : null;
  // Opened from here while it was unread, a chat keeps its row until the next one opens.
  const [opened, setOpened] = useState({ id: openId, stays: false });
  if (opened.id !== openId) setOpened({ id: openId, stays: Boolean(openId && chats[openId]?.unread) });

  const rows = brought ? brought.rows : rowsOf({ chats, lists, outbox }, tab, opened.stays ? openId : undefined);
  const order = useStillUnderPointer(rows);
  // The first page when there is none yet, otherwise the next one.
  const more = () => void readList(tab, list.ready).catch(() => undefined);
  if (order.rows.length) {
    return <Rows hold={order.hold} list={brought ? { ...list, next: brought.next } : list} onMore={more} openId={openId} rows={order.rows} />;
  }
  if (list.problem) return <Failed onAgain={more} problem={list.problem} />;
  if (!list.ready && !brought) return <div className={styles.rows}><Waiting rows={5} /></div>;
  return <div className={styles.rows}><Nothing none={none} onArchived={onArchived} tab={tab} /></div>;
}

function Nothing({ none, onArchived, tab }: { none: boolean; onArchived: () => void; tab: ChatTab }) {
  if (tab === "unread") return <Empty icon="check" title="You're all caught up" />;
  if (tab === "archived") return <Empty title="Nothing archived">Chats you archive are kept here until something new arrives.</Empty>;
  return none ? <Empty icon="message" title="No chats yet">When an invite is sent, the chat about it starts here.</Empty>
    : <Empty actions={<button className="button secondary" onClick={onArchived} type="button">Show archived</button>} title="Everything is archived" />;
}

function Found({ openId, waiting }: { openId?: string; waiting: boolean }) {
  const chats = useMessages((state) => state.chats);
  const result = useMessages((state) => state.search);
  if (!result?.ready) {
    if (result?.problem) return <Failed onAgain={() => void search(result.q)} problem={result.problem} />;
    return <div className={styles.rows}><Waiting rows={3} /></div>;
  }
  const rows = result.found.flatMap(({ found, id }): Row[] => (chats[id] ? [{ ...chats[id], found }] : []));
  if (rows.length) return <Rows list={result} onMore={() => void search(result.q, true)} openId={openId} q={result.q} rows={rows} />;
  if (waiting || result.loading) return <div className={styles.rows}><Waiting rows={3} /></div>;
  return <div className={styles.rows}><Empty title="Nothing found">{`No person, home or message fits “${result.q}”.`}</Empty></div>;
}

function Rows({ hold, list, onMore, openId, q, rows }: {
  hold?: ReturnType<typeof useStillUnderPointer>["hold"];
  list: Pick<ListState, "loading" | "next" | "problem">;
  onMore: () => void;
  openId?: string;
  q?: string;
  rows: Row[];
}) {
  const { now, zone } = useClock(endsOf(rows));
  const drafts = useMessages((state) => state.drafts);
  const outbox = useMessages((state) => state.outbox);
  const box = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const onMoreRef = useRef(onMore);
  useEffect(() => { onMoreRef.current = onMore; });
  useSliding(box, rows.map(({ id }) => id).join());
  useOpenRowInView(box, openId);
  useRowAfterChat(box, openId);

  const canLoad = Boolean(list.next) && !list.loading && !list.problem;
  useEffect(() => {
    if (!canLoad || !end.current) return;
    const nearEnd = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) onMoreRef.current(); });
    nearEnd.observe(end.current);
    return () => nearEnd.disconnect();
  }, [canLoad, rows.length]);

  return (
    <nav aria-label="Chats" className={styles.rows} onKeyDown={moveBetweenRows} ref={box} {...hold}>
      <ul>
        {rows.map((chat) => (
          <ChatRow chat={chat} draft={chat.id === openId ? undefined : drafts[chat.id]} key={chat.id} now={now} open={chat.id === openId} outgoing={outbox[chat.id]?.at(-1)} q={q} zone={zone} />
        ))}
      </ul>
      <div className={styles.end} ref={end} />
      {list.loading ? <Waiting rows={1} /> : null}
      {list.problem ? <Failed onAgain={onMore} problem={list.problem} /> : null}
    </nav>
  );
}

/** Arrow keys go from row to row, as in every list of chats. */
function moveBetweenRows(event: KeyboardEvent<HTMLElement>) {
  if (!["ArrowDown", "ArrowUp", "End", "Home"].includes(event.key)) return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("li > a"));
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  event.preventDefault();
  rows[event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
}

function Waiting({ rows }: { rows: number }) {
  return (
    <div aria-busy="true" role="status">
      <span className="visually-hidden">Loading</span>
      {Array.from({ length: rows }, (_, index) => (
        <div className={styles.waiting} key={index}>
          <Skeleton height={48} radius="50%" width={48} />
          <span><Skeleton height={16} width="45%" /><Skeleton height={16} width="60%" /><Skeleton height={16} width="90%" /></span>
        </div>
      ))}
    </div>
  );
}

function Failed({ onAgain, problem }: { onAgain: () => void; problem: Problem }) {
  return <div className={styles.more}><Refusal action={<button className="link" onClick={onAgain} type="button">Try again</button>} refusal={{ ...problem, ok: false }} /></div>;
}

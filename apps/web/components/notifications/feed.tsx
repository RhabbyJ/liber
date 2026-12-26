"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { dayKey, dayName } from "../../lib/format";
import { useLive } from "../../lib/live";
import { byDay, upToDate, withOlder, type FeedPage } from "../../lib/notification-list";
import { currentPerson, onPersonChange, PERSON_HEADER } from "../../lib/whose-tab";
import { MarkAllRead } from "../shell/mark-all-read";
import { NotificationRows } from "../shell/notification-rows";
import { Empty } from "../ui/feedback";
import { Tabs } from "../ui/tabs";
import { useNow } from "../ui/time";
import { toast } from "../ui/toast";
import styles from "./feed.module.css";

const ALL = "/notifications";
const UNREAD = "/notifications?show=unread";

/** What was loaded of each list. Back brings the page as it once came, with the first rows only. */
const left = new Map<string, FeedPage>();
if (typeof window !== "undefined") onPersonChange(() => left.clear());

/** The rows this visit had when it was left. Its step in the history carries the list's name; by link one comes from a step of another page. */
const leftBy = (address: string) => (typeof window !== "undefined" && (history.state as { notices?: string } | null)?.notices === address ? left.get(address) : undefined);

/** The frame's count, which is live. Until the frame has it: what came with the page. */
function useUnread(initial: number) {
  const { at, unreadNotifications } = useLive();
  return at ? unreadNotifications : initial;
}

/** All, Unread, and one button for everything that is unread. Also while the page loads, with what the frame knows. */
export function NotificationBar({ nothing = false, unread = 0 }: { nothing?: boolean; unread?: number }) {
  const unreadOnly = useSearchParams().get("show") === "unread";
  const count = useUnread(unread);
  const { at, recent } = useLive();
  const bar = useRef<HTMLDivElement>(null);
  // The button is gone then. Whoever pressed it by keyboard goes on from the tabs beside it.
  const goOn = (byKeyboard: boolean) => { if (byKeyboard) bar.current?.querySelector<HTMLElement>("[aria-current]")?.focus(); };
  // Whoever has nothing yet has nothing to choose from, until the first one arrives.
  if (at ? !recent.length : nothing) return null;
  return (
    <div className={styles.bar} ref={bar}>
      <Tabs current={unreadOnly ? UNREAD : ALL} items={[{ href: ALL, label: "All" }, { count, href: UNREAD, label: "Unread" }]} label="Notifications" />
      {count ? <MarkAllRead onDone={goOn} /> : null}
    </div>
  );
}

/**
 * The list by day. The first page comes with the page; what arrives, is read somewhere else or was replaced by something
 * newer shows by itself, and older ones on demand. In "Unread" a row stays after it was opened, so that nothing jumps.
 */
export function NotificationFeed({ first, unread, unreadOnly }: { first: FeedPage; unread: number; unreadOnly: boolean }) {
  const address = unreadOnly ? UNREAD : ALL;
  const [before] = useState(() => leftBy(address));
  const [{ items, next }, setShown] = useState(before ?? first);
  const [loading, setLoading] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const now = useNow();
  useEffect(() => {
    left.set(address, { items, next });
    history.replaceState({ ...history.state, notices: address }, "");
  }, [address, first, items, next]);

  // The frame reads its few newest again whenever something changes; that says when to read this list again.
  const { at, recent, unreadNotifications: count } = useLive();
  const change = `${count}:${recent.find(({ read }) => !unreadOnly || !read)?.id}`;
  const known = useRef(before ? "" : `${unread}:${first.items[0]?.id}`);
  useEffect(() => {
    if (!at || change === known.current) return;
    let replaced = false;
    void readPage({ unreadOnly }).then((page) => {
      if (replaced) return;
      known.current = change;
      setShown((shown) => ({ ...shown, items: upToDate(shown.items, page, { allRead: !count, unreadOnly }) }));
    }, () => { /* The next counts bring it, a minute later at most. */ });
    return () => { replaced = true; };
  }, [at, change, count, unreadOnly]);

  // Everything was read, here or in another window: the dots go with the count and not a request later.
  const rows = at && !count ? items.map((item) => ({ ...item, read: true })) : items;

  async function loadOlder(byKeyboard: boolean) {
    if (!next || loading) return;
    setLoading(true);
    try {
      const page = await readPage({ before: next, unreadOnly });
      setShown((shown) => ({ items: withOlder(shown.items, page), next: page.next }));
      // Whoever came by keyboard goes on reading at the first new one instead of below all of them.
      if (byKeyboard) requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>("a")[items.length]?.focus());
    } catch {
      toast("Couldn't load older notifications. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!items.length) return unreadOnly ? <Empty icon="bell" title="You're all caught up" /> : <Empty icon="bell" title="Nothing yet">Invites, tours and decisions show up here.</Empty>;
  return (
    <div className="stack loose" ref={list}>
      {byDay(rows).map(({ day, told }) => (
        <section aria-labelledby={`day-${day}`} key={day}>
          <h2 className={styles.day} id={`day-${day}`}>{dayName(told[0].createdAt, now)}</h2>
          <ul className="rows">
            <NotificationRows
              items={told}
              onOpen={({ id }) => setShown((shown) => ({ ...shown, items: shown.items.map((item) => (item.id === id ? { ...item, read: true } : item)) }))}
              timeOnly={day !== dayKey(now)}
            />
          </ul>
        </section>
      ))}
      {next ? (
        <button aria-disabled={loading || undefined} className={`button secondary ${styles.more}`} data-busy={loading ? "" : undefined} onClick={(event) => void loadOlder(event.detail === 0)} type="button">
          Show older
        </button>
      ) : null}
    </div>
  );
}

async function readPage({ before, unreadOnly }: { before?: string; unreadOnly: boolean }): Promise<FeedPage> {
  const query = new URLSearchParams({ ...(before ? { before } : {}), show: unreadOnly ? "unread" : "all" });
  const response = await fetch(`/api/notifications/feed?${query}`, { cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error();
  return response.json() as Promise<FeedPage>;
}

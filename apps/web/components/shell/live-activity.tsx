"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useReducer, useRef } from "react";
import { pageOf } from "../../lib/internal-path";
import { arrivals, refreshLive, useLive, type Live } from "../../lib/live";
import { logInAgainFor, loginFor } from "../../lib/login-link";
import { isPrivatePage } from "../../lib/private-page";
import { typedHere } from "../../lib/typed";
import { isWaiting } from "../messaging/unsent";
import { useRefreshBelow } from "../ui/overlay";
import { dropToast, toast } from "../ui/toast";
import { useSeen } from "./shows";
import { watchLive } from "./watch-live";

/** Whoever logs out in this window sees another page before that. */
const LOGGING_OUT_MS = 1_500;

/**
 * Keeps the unread counts current, announces what just arrived, puts unread messages in the tab title, and notices when the
 * session has ended or belongs to somebody else. `initial` is a promise, so the page never waits for it. Renders nothing.
 */
export function LiveActivity({ initial, userId }: { initial: Promise<Live | null>; userId: string }) {
  const { unreadConversations } = useLive();
  const pathname = usePathname();
  const refreshBelow = useRefreshBelow();
  const receive = useRef<(next: Live) => void>(() => {});
  /** The session has ended. Whoever then logs in over the page keeps this component, so it has to begin anew. */
  const over = useRef(false);
  const [round, beginAnew] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const live = watchLive({
      onBack: refreshBelow,
      onEnd(why) {
        over.current = true;
        if (why === "somebody-else") makeWay();
        else leaving = setTimeout(() => sayLoggedOut(refreshBelow), LOGGING_OUT_MS);
      },
      onNews: announce,
      userId,
    });
    receive.current = live.receive;
    return () => {
      clearTimeout(leaving);
      live.stop();
    };
  }, [refreshBelow, round, userId]);

  // The page brings its own counts, again after every refresh of it; the connection above stays as it is.
  useEffect(() => {
    let replaced = false;
    void initial.then((next) => {
      if (replaced || !next) return;
      if (over.current) {
        over.current = false;
        dropToast(SESSION);
        beginAnew();
      } else receive.current(next);
    }, () => {});
    return () => { replaced = true; };
  }, [initial, round, userId]);

  // What somebody wrote in a chat and closed before it was sent goes out from every page, or they hear that it did not.
  // Nothing of Messages loads for that unless something is waiting. Another tab can have left it here before it was closed.
  useEffect(() => {
    const look = () => { if (isWaiting()) void import("../messaging/outbox").then(({ enter }) => enter(), () => undefined); };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [pathname]);

  // Something that was not seen in a chat counts as soon as somebody leaves it.
  useEffect(() => (pathname.startsWith("/messages/") ? refreshLive : undefined), [pathname]);

  // "(2) Messages · LiberDoor": the count follows every title the pages set, and names nobody.
  useEffect(() => {
    const prefix = unreadConversations ? `(${unreadConversations > 99 ? "99+" : unreadConversations}) ` : "";
    const apply = () => {
      // Between two pages there is no title for a moment, and the browser drops the space at the end of "(2) ".
      const title = document.title.replace(/^\(\d+\+?\)\s*/, "");
      if (title && document.title !== prefix + title) document.title = prefix + title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { characterData: true, childList: true, subtree: true });
    return () => observer.disconnect();
  }, [unreadConversations]);

  return <Suspense><ReadHere /></Suspense>;
}

/** Opening the page a notification leads to is as good as pressing it. The next photo of a home is not another page. */
function ReadHere() {
  const pathname = usePathname();
  const parameters = new URLSearchParams(useSearchParams());
  parameters.delete("photo");
  const query = parameters.toString();
  useSeen(query ? `${pathname} ${pathname}?${query}` : pathname);
  return null;
}

/** Both notes are about the same thing, so the later one takes the place of the earlier. */
const SESSION = "session";

/** Nothing of somebody who was logged out stays on the screen, except next to something they have typed. */
function sayLoggedOut(refresh: () => void) {
  const { pathname, search } = location;
  if (/^\/(login|signup)$/.test(pathname)) return;
  const isPrivate = isPrivatePage(pathname);
  if (isPrivate && !typedHere()) {
    location.replace(logInAgainFor(pathname + search));
    return;
  }
  toast("You're logged out.", { href: loginFor(pathname + search), label: "Log in" }, SESSION);
  if (!isPrivate) refresh();
}

/** Somebody else has logged in in another tab, so this page is not for them. */
function makeWay() {
  if (typedHere()) toast("You're logged in with another account now.", { label: "Load page", onClick: () => location.reload() }, SESSION);
  else location.reload();
}

const isShown = (page: string) => document.querySelector(`[data-shows~="${CSS.escape(page)}"]`) !== null;

/** One thing that arrived. It leads there, unless that is the page already open. */
function say(item: Live["recent"][number], again = true) {
  const { actionLabel, href, title } = item;
  const { pathname, search } = location;
  const page = pageOf(href);
  const isHere = page === pathname || page === pathname + search;
  // An open chat or letter says it itself, and so does a page that shows it as well.
  if ((isHere && /^\/(messages|negotiations)\//.test(pathname)) || isShown(page) || document.querySelector(`[data-chat] a[href="${CSS.escape(href)}"]`)) return;
  // A first letter: the counts are here a moment before the line in the open chat that leads to it.
  if (again && pathname.startsWith("/messages/") && page.startsWith("/negotiations/")) setTimeout(() => say(item, false), 1_500);
  else toast(title, isHere ? undefined : { href, label: actionLabel }, page);
}

/** One line per thing that arrived. */
function announce(before: Live, after: Live) {
  const { pathname } = location;
  const told = arrivals(before, after);
  // The page of notifications shows them itself.
  if (pathname !== "/notifications") for (const item of told.slice(0, 2).reverse()) say(item);
  // An answer, a tour or an ending also leaves a line in the chat. That is one event, and it was just said.
  if (told.length || after.unreadConversations <= before.unreadConversations || pathname.startsWith("/messages")) return;
  if (!after.newestChat) return;
  const chat = `/messages/${after.newestChat.id}`;
  if (!isShown(chat)) toast(`New message from ${after.newestChat.name}`, { href: chat, label: "Open" });
}

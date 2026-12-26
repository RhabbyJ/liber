import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Messenger, MessengerSkeleton } from "../../components/messaging/messenger";
import { Start } from "../../components/messaging/start";
import { reportError } from "../../server/core/report";
import { featureOn } from "../../server/features";
import { chatPage, hasChats } from "../../server/messaging/chats";
import { getSessionUser } from "../../server/session";

/** The same for every chat: whom somebody writes with has no place in the history of the browser. */
export const metadata: Metadata = { title: "Messages" };

/** The keyboard of a phone makes the page smaller instead of covering it, so the box to write in stays above it. */
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export default function MessagesLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<MessengerSkeleton />}><Chats>{children}</Chats></Suspense>;
}

async function Chats({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  // The page itself sends them to the login, which knows the way back to it.
  if (!user) return children;
  if (!featureOn("MESSAGING", user.id)) notFound();
  const first = await chatPage(user.id, { tab: "all" }).catch(async (error: unknown) => {
    await reportError("messages.list", error);
    return null;
  });
  // An empty list can also mean that all of them are archived.
  const none = !first?.rows.length && !(await hasChats(user.id).catch(() => true));
  return <Messenger first={first} start={none ? <Start icon="message" title="No chats yet" user={user} /> : undefined}>{children}</Messenger>;
}

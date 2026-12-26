import type { Chat } from "../messaging/chat";

/** How many new messages there are, beside a name. A muted chat keeps it to itself, as in Messages. */
export function Unread({ chat }: { chat: Chat | null }) {
  if (!chat?.unread || chat.muted) return null;
  return <span className="count">{chat.unread > 99 ? "99+" : chat.unread}<span className="visually-hidden"> unread</span></span>;
}

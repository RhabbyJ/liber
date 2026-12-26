"use client";

import type { ReactNode } from "react";
import { toast, toastRefusal } from "../ui/toast";
import type { Chat } from "./chat";
import { leaveRow } from "./focus";
import { changeChat, sawUpTo, type ChatChange } from "./sync";
import { goTo, goToList } from "./where";

/** What somebody changes about a chat only for themselves: in the menu of the `open` one, and in the one of its row. */
export function ChatChanges({ chat: { answered, archived, id, lastSeq, muted, newsSeq, unread }, close, open }: { chat: Chat; close: () => void; open: boolean }) {
  /** False, with the reason on the screen, when the server refuses. */
  async function change(next: ChatChange) {
    const problem = await changeChat(id, next);
    if (problem) toastRefusal(problem);
    return !problem;
  }
  async function changeWithUndo(next: ChatChange, before: ChatChange, done: string) {
    if (!(await change(next))) return;
    toast(done, {
      label: "Undo",
      onClick: () => {
        void change(before);
        if (open && "archived" in next && next.archived) goTo(id);
      },
    }, `${Object.keys(next)[0]} ${id}`);
  }

  const item = (label: string, act: () => void): ReactNode => (
    <button
      className="menu-item"
      onClick={() => {
        close();
        leaveRow();
        act();
      }}
      role="menuitem"
      type="button"
    >
      {label}
    </button>
  );
  return (
    <>
      {unread ? item("Mark as read", () => sawUpTo(id, lastSeq)) : null}
      {/* Whoever has only an invite, or no word from the other person, has nothing to come back to. */}
      {!unread && answered && newsSeq ? item("Mark as unread", () => {
        if (open) goToList();
        void change({ unread: true });
      }) : null}
      {item(muted ? "Unmute" : "Mute", () => void changeWithUndo({ muted: !muted }, { muted }, muted ? "Unmuted" : "Muted. No counts, and no emails about messages."))}
      {item(archived ? "Move out of the archive" : "Archive", () => {
        if (open && !archived) goToList();
        void changeWithUndo({ archived: !archived }, { archived }, archived ? "Moved back to your messages" : "Archived until something new arrives");
      })}
    </>
  );
}

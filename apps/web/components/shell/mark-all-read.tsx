"use client";

import { useState } from "react";
import { markAllNotificationsRead } from "../../lib/notification-client";
import { toast } from "../ui/toast";

/** It is gone once it has worked. `onDone` says where the keyboard goes on. */
export function MarkAllRead({ onDone }: { onDone: (byKeyboard: boolean) => void }) {
  const [isMarking, setMarking] = useState(false);
  async function markAll(byKeyboard: boolean) {
    if (isMarking) return;
    setMarking(true);
    const done = await markAllNotificationsRead();
    setMarking(false);
    if (done) onDone(byKeyboard);
    else toast("Couldn't mark them as read. Try again.");
  }
  return <button aria-disabled={isMarking || undefined} className="button ghost sm" data-busy={isMarking ? "" : undefined} onClick={(event) => void markAll(event.detail === 0)} type="button">Mark all read</button>;
}

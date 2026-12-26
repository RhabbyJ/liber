"use client";

import { useEffect } from "react";
import { refreshLive } from "../../lib/live";
import { seeInvite } from "../../server/invites/actions";

/** Tells the seller that the invite was seen, once it really is on the buyer's screen: not in a tab in the background. */
export function SeenMark({ inviteId, seq }: { inviteId: string; seq: number }) {
  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== "visible") return;
      stop();
      const form = new FormData();
      form.set("inviteId", inviteId);
      form.set("seq", String(seq));
      // Not worth a word to anybody when it fails: the next visit says it again.
      seeInvite(null, form).then(refreshLive, () => undefined);
    };
    const stop = () => document.removeEventListener("visibilitychange", look);
    document.addEventListener("visibilitychange", look);
    look();
    return stop;
  }, [inviteId, seq]);
  return null;
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { refreshLive, useLive } from "../../lib/live";

/** Somebody is in the middle of a question: the page under it stays as it is until they are done. */
const busy = () => document.querySelector("dialog[open], [data-asking]") !== null;

/**
 * Two admins work on the same list, so a page shows what the other one did meanwhile: when the number of open decisions
 * changes, and when somebody comes back to the window. `waiting` is that number as the page itself knows it.
 */
export function KeepFresh({ waiting }: { waiting: number }) {
  const router = useRouter();
  const { adminWork } = useLive();
  const latest = useRef({ adminWork, waiting });
  /** Before it was read for the first time, the number says 0 too. */
  const known = useRef(false);
  /** The number has changed since the page was made. */
  const behind = useRef(false);
  useEffect(() => { latest.current = { adminWork, waiting }; });

  // The page is newer than the number beside "Admin": this admin has just decided something.
  useEffect(() => {
    behind.current = false;
    if (latest.current.adminWork !== waiting) refreshLive();
  }, [waiting]);
  // The number is newer. The page follows at once, or when a question is closed and the focus is back on the page.
  useEffect(() => {
    known.current ||= adminWork > 0;
    behind.current = known.current && adminWork !== latest.current.waiting;
    const follow = () => {
      if (!behind.current || busy()) return;
      behind.current = false;
      router.refresh();
    };
    follow();
    document.addEventListener("focusin", follow);
    return () => document.removeEventListener("focusin", follow);
  }, [adminWork, router]);

  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible" && !busy()) router.refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [router]);

  return null;
}

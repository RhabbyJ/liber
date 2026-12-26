"use client";

import { useEffect, useLayoutEffect } from "react";
import { enter, onOtherTab } from "../../lib/whose-tab";
import { useRefreshBelow } from "../ui/overlay";

/** Says whose tab this is now. It stands before the page, so that everything there already begins with the right person. */
export function WhoseTab({ person }: { person: string }) {
  const refreshBelow = useRefreshBelow();
  useLayoutEffect(() => { enter(person); }, [person]);
  // Somebody has logged in in another tab. With a person in this one, live-activity.tsx finds out who is there now.
  useEffect(() => (person ? undefined : onOtherTab((other) => { if (other) refreshBelow(); })), [person, refreshBelow]);
  return null;
}

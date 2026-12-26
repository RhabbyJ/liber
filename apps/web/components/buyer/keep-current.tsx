"use client";

import type { DealState } from "../../lib/deal-text";
import { useFreshPage } from "../../lib/fresh-page";
import { useRefreshBelow } from "../ui/overlay";
import { onceSent } from "./marks";

/** Keeps a list of buyers current: who is looking, and what is open with them. Whoever was saved a moment ago is on it when it is read again. */
export function KeepCurrent({ asOf, deals = [] }: { asOf: string; deals?: { state: DealState }[] }) {
  const refresh = useRefreshBelow();
  useFreshPage({ asOf, read: () => onceSent(refresh), until: deals.flatMap(({ state }) => (state.kind === "waiting" ? [state.replyBy] : [])).sort()[0] });
  return null;
}

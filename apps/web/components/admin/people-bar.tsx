"use client";

import { DetailBar } from "../ui/overlay";
import { Keys } from "./keys";
import { useWayBack, type Place } from "./way";

/** Above a person who was not opened from the desk: back to the case, the search or the history one came from. `keys`: something waits here. */
export function PeopleBar({ here, keys }: { here: Place; keys: boolean }) {
  return <DetailBar actions={keys ? <Keys /> : undefined} back={useWayBack(here) ?? { href: "/admin/people", label: "People" }} />;
}

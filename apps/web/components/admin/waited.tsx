"use client";

import { waited } from "../../lib/admin-text";
import { dateTime } from "../../lib/format";
import { useNow } from "../ui/time";

/** How long something has been waiting: "4 days". */
export function Waited({ since }: { since: string }) {
  return <time dateTime={since} title={dateTime(since)}>{waited(since, useNow())}</time>;
}

import { ownClock } from "../../lib/tour-times";
import { useZone } from "./use-clock";

/** What a clock shows at that moment where the reader is, unless it is the same as in Los Angeles. */
export function OwnTime({ at }: { at: Date | string }) {
  const own = ownClock(at, useZone());
  return own ? <small className="meta">{own} your time</small> : null;
}

import { endTime } from "../../lib/format";
import type { ListedLetter } from "../../server/loi/list";
import { Status } from "../ui/feedback";
import { TimeLeft } from "../ui/time";

/** How a letter stands, and how long whoever has to answer still has. On hold nobody can, but the time runs on. */
export function Standing({ className, letter: { deadline, label, runsOut, tone, turn } }: { className?: string; letter: ListedLetter }) {
  return (
    <span className={className}>
      <Status tone={tone === "info" ? undefined : tone}>{label}</Status>
      {deadline ? <TimeLeft className="meta" over="Time is up" until={deadline} urgentHours={turn === "you" ? 6 : 0} /> : null}
      {runsOut ? <span className="meta">Runs out {endTime(runsOut)}</span> : null}
    </span>
  );
}

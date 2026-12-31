"use client";

import { INVITE_HOURS } from "@liber/validators";
import type { HomeFacts } from "../../lib/home-facts";
import type { MatchLine } from "../../lib/match";
import { firstName, type Person } from "../../lib/person";
import { FitBar, matchHeadline, MatchList } from "../home/match-list";
import { Dialog, DialogBody } from "../ui/dialog";
import { TimeLeft, useNow } from "../ui/time";
import { InvitedHome } from "./invited-home";
import { From, Words } from "./letter";
import { ReceivedCard } from "./received-card";

/** What an invite will look like. Made of the buyer's own parts, so that nobody has to guess what the other side sees. */
export type Preview = { home: HomeFacts; idVerified: boolean; lines: MatchLine[]; message: string; seller: Person };

/** In the buyer's list. */
export function PreviewCard({ home, lines, message, seller }: Preview) {
  const until = new Date(useNow().getTime() + INVITE_HOURS * 3_600_000).toISOString();
  return (
    <ReceivedCard fit={lines} fresh home={home} message={message} person={seller}>
      <TimeLeft exact until={until} what={`Reply to ${firstName(seller)}`} />
    </ReceivedCard>
  );
}

/** The whole page behind it. */
export function PreviewDialog({ home, idVerified, lines, message, name, onClose, open, seller }: Preview & { name: string; onClose: () => void; open: boolean }) {
  return (
    <Dialog onClose={onClose} open={open} title={`What ${name} sees`} wide>
      <DialogBody>
        <InvitedHome aside={<section aria-label="Your message" className="card"><From idVerified={idVerified} person={seller}>Invited you just now</From><Words>{message}</Words></section>} home={home} verified>
          {lines.length ? (
            <section className="section">
              <div className="spread"><h3>How it fits you</h3><span className="soft">{matchHeadline(lines)}</span></div>
              <FitBar lines={lines} />
              <MatchList lines={lines} reader="BUYER" />
            </section>
          ) : null}
        </InvitedHome>
      </DialogBody>
    </Dialog>
  );
}

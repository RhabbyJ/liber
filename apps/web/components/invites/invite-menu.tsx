"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icon";
import { ReportDialog } from "../messaging/report-dialog";
import { BlockButton } from "../people/block-button";
import { Popover } from "../ui/popover";

/** What a buyer rarely needs on an invite. `openingId` is the line with the seller's words, `blocked` whether this buyer has blocked them already. */
export function InviteMenu({ blocked, conversationId, inviteId, message, name, openingId }: {
  blocked: boolean;
  conversationId: string;
  inviteId: string;
  message: string;
  name: string;
  openingId: string;
}) {
  const router = useRouter();
  const [isReporting, setReporting] = useState(false);
  return (
    <>
      <Popover align="end" className="menu" label="More" role="menu" trigger={(props) => <button {...props} aria-label="More" className="icon-button"><Icon name="more" /></button>}>
        {(close) => (
          <>
            <button className="menu-item" data-tone="bad" onClick={() => { close(); setReporting(true); }} role="menuitem" type="button">Report this invite</button>
            {blocked ? null : <BlockButton className="menu-item" name={name} onBlocked={() => { close(); router.refresh(); }} target={{ inviteId }}>Block {name}</BlockButton>}
          </>
        )}
      </Popover>
      <ReportDialog
        blocked={blocked}
        conversationId={conversationId}
        messageId={openingId}
        name={name}
        onClose={() => setReporting(false)}
        onDone={() => router.refresh()}
        open={isReporting}
        text={message}
        title="Report this invite"
      />
    </>
  );
}

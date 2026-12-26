"use client";

import { INVITE_REMINDER } from "@liber/validators";
import Link from "next/link";
import { useState } from "react";
import { remindInvite } from "../../server/invites/actions";
import { Icon } from "../icon";
import { ConfirmButton } from "../ui/confirm-button";
import { Popover } from "../ui/popover";
import { useNow } from "../ui/time";
import { WithdrawInvite } from "./end-invite";
import styles from "./sent-list.module.css";

/** Asking once more, from `at` on. It shows what the buyer will read, because the words are not the seller's own. */
export function RemindButton({ at, inviteId, name, onDone }: { at: string; inviteId: string; name: string; onDone?: () => void }) {
  const now = useNow();
  const [sent, setSent] = useState(false);
  if (sent || Date.parse(at) > now.getTime()) return null;
  return (
    <ConfirmButton
      action={remindInvite} className="button secondary sm" confirm="Send reminder" danger={false} fields={{ inviteId }}
      label="Send a reminder" onSuccess={() => { setSent(true); onDone?.(); }} title={`Remind ${name}?`}
    >
      <div className="stack tight">
        <p>{name} gets this message. You can send one reminder for each invite.</p>
        <p className={styles.quote}>{INVITE_REMINDER.text}</p>
      </div>
    </ConfirmButton>
  );
}

/** What a seller rarely needs while an invite waits. */
export function SentMenu({ chatHref, inviteId, name, sentAt }: { chatHref: string | null; inviteId: string; name: string; sentAt: string }) {
  return (
    <Popover align="end" className="menu" label={`Invite to ${name}`} role="menu" trigger={(props) => <button {...props} aria-label={`More for ${name}`} className="icon-button"><Icon name="more" /></button>}>
      {(close) => (
        <>
          {chatHref ? <Link className="menu-item" href={chatHref} role="menuitem"><Icon name="message" size={20} />Open chat</Link> : null}
          <WithdrawInvite className="menu-item" inviteId={inviteId} name={name} onDone={close} sentAt={sentAt}><Icon name="close" size={20} />Withdraw invite</WithdrawInvite>
        </>
      )}
    </Popover>
  );
}

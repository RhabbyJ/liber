"use client";

import { INVITES_PER_DAY } from "@liber/validators";
import type { ReactNode } from "react";
import { declineInvite, withdrawInvite } from "../../server/invites/actions";
import { ConfirmButton } from "../ui/confirm-button";
import { useNow } from "../ui/time";

type Ending = {
  /** The words on the button that asks. */
  children?: ReactNode;
  className?: string;
  inviteId: string;
  /** The other person's first name. */
  name: string;
  onDone?: () => void;
};

/** How a buyer says no, wherever the invite is shown: here, in its chat, and also while a review pauses it. */
export function DeclineInvite({ children = "Decline", className = "button secondary", inviteId, name, onDone }: Ending) {
  return (
    <ConfirmButton action={declineInvite} cancel="Keep it" className={className} confirm="Decline" fields={{ inviteId }} label={children} onSuccess={onDone} title="Decline this invite?">
      <p>This ends the invite, and {name} is told. If you change your mind, {name} can invite you again.</p>
    </ConfirmButton>
  );
}

/** How a seller takes an invite back that nobody has answered. */
export function WithdrawInvite({ children = "Withdraw invite", className = "button secondary", inviteId, name, onDone, sentAt }: Ending & { sentAt: string }) {
  const counts = useNow().getTime() - Date.parse(sentAt) < 24 * 3_600_000;
  return (
    <ConfirmButton action={withdrawInvite} cancel="Keep it" className={className} confirm="Withdraw" fields={{ inviteId }} label={children} onSuccess={onDone} title="Withdraw this invite?">
      <p>This ends the invite, and {name} is told. You can invite {name} again later.{counts ? ` It still counts as one of your ${INVITES_PER_DAY} in 24 hours.` : ""}</p>
    </ConfirmButton>
  );
}

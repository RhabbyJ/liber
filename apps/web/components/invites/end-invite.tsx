"use client";

import type { ReactNode } from "react";
import { declineInvite, withdrawInvite } from "../../server/invites/actions";
import { ConfirmButton } from "../ui/confirm-button";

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
      <p>This ends the invite, and {name} is told. If you change your mind, you can let {name} know here.</p>
    </ConfirmButton>
  );
}

/** How a seller takes an invite back that nobody has answered. */
export function WithdrawInvite({ children = "Withdraw invite", className = "button secondary", inviteId, name, onDone }: Ending) {
  return (
    <ConfirmButton action={withdrawInvite} cancel="Keep it" className={className} confirm="Withdraw" fields={{ inviteId }} label={children} onSuccess={onDone} title="Withdraw this invite?">
      <p>This ends the invite, and {name} is told. You can invite {name} again later. It still counts as an invite you sent.</p>
    </ConfirmButton>
  );
}

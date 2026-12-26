"use client";

import { stillInterested } from "../../server/invites/actions";
import { ActionForm, SubmitButton } from "../ui/form";

/** One press that tells the seller of an invite that is over. The page that comes with the answer says so, without the button. */
export function StillInterested({ className, inviteId, onDone }: { className: string; inviteId: string; onDone?: () => void }) {
  return (
    <ActionForm action={stillInterested} fields={{ inviteId }} onSuccess={onDone}>
      <SubmitButton className={className}>I&apos;m still interested</SubmitButton>
    </ActionForm>
  );
}

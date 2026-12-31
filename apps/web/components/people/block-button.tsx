"use client";

import type { ReactNode } from "react";
import type { BlockTarget } from "../../server/blocks/blocks";
import { block } from "../../server/blocks/actions";
import { ConfirmButton } from "../ui/confirm-button";

/**
 * Blocks the other person, after saying what that does. The same words wherever somebody can be blocked. `onBlocked` brings
 * the page up to date: the action does not, because with an overlay open that can load the whole site anew.
 */
export function BlockButton({ children, className, name, onBlocked, target }: {
  children?: ReactNode;
  className?: string;
  name: string;
  onBlocked: () => void;
  target: BlockTarget;
}) {
  return (
    <ConfirmButton action={block} className={className} confirm="Block" fields={target} label={children ?? `Block ${name}`} onSuccess={onBlocked} title={`Block ${name}?`}>
      <p>Everything open between you ends now: invites, chats, tours and LOIs. You won&apos;t find, invite or write to each other.</p>
      <p>{name} isn&apos;t told that you blocked them. You can unblock people in your account, but what ended stays ended.</p>
    </ConfirmButton>
  );
}

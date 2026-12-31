"use client";

import { addMySide } from "../../server/account/settings";
import type { Side } from "../../server/authz";
import { ConfirmButton } from "../ui/confirm-button";
import styles from "./account.module.css";

/** Adds selling to an account that only buys, or buying to one that only sells. `costs`: what they read about the price of the ID check. */
export function AddSide({ className, costs, side }: { className?: string; costs?: string; side: Side }) {
  const sells = side === "SELLER";
  return (
    <ConfirmButton
      action={addMySide} className={className} confirm={sells ? "Start selling" : "Start buying"} danger={false} fields={{ side }}
      label={sells ? "Start selling" : "Start buying"} title={sells ? "Start selling, too?" : "Start buying, too?"}
    >
      <ul className={styles.lines}>
        <li>{sells ? "Add your home. Nobody sees it until you invite them." : "Say what you want. Sellers can then invite you."}</li>
        {sells ? <li>Once we&apos;ve verified it, you see whole profiles and can invite buyers.</li> : null}
        {costs ? <li>{costs}</li> : null}
        <li>{sells ? "Your buyer profile, invites and chats stay as they are." : "Your homes, invites and chats stay as they are."}</li>
      </ul>
    </ConfirmButton>
  );
}

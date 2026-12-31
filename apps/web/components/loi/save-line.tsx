"use client";

import { Icon } from "../icon";
import { WayOut } from "../ui/form";
import type { Saving } from "./draft-keeper";
import styles from "./save-line.module.css";

/** Whether what somebody wrote is safe. Quiet as long as it is. */
export function SaveLine({ saving }: { saving: Saving }) {
  return <span aria-live="polite" className={styles.line} data-kind={saving.kind}>{wordsFor(saving)}</span>;
}

function wordsFor(saving: Saving) {
  switch (saving.kind) {
    case "idle": return null;
    case "offline": return <>Not saved yet. LiberDoor keeps trying.</>;
    // Of another device a dialog tells, see Elsewhere.
    case "refused": return saving.code === "DRAFT_CHANGED" ? null : <span>{saving.code === "SIGNED_OUT" ? "You're logged out." : saving.words} <WayOut code={saving.code ?? ""} /></span>;
    case "saved": return <><Icon name="check" size={16} />Saved</>;
    case "saving": return <>Saving</>;
  }
}

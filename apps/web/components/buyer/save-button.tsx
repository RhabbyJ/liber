"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icon";
import { markBuyer, useMarks } from "./marks";
import { bringBack } from "./notes";
import styles from "./save-button.module.css";

/** The heart on a buyer: saves and removes at once, says so, and can be undone. Every heart of the same buyer agrees. */
export function SaveButton({ buyerProfileId: id, name, onPicture = false, words = false, ...fromServer }: {
  buyerProfileId: string;
  /** With `hidden` and `saved`: the marks as the server knew them when it made the page. */
  changedAt?: string | null;
  hidden?: boolean;
  name: string;
  /** White, for the corner of a picture. */
  onPicture?: boolean;
  saved: boolean;
  /** Also say "Save" or "Saved", where there is room. */
  words?: boolean;
}) {
  const { hidden, saved } = useMarks(id, fromServer);
  const [pressed, setPressed] = useState(false);
  // Wherever somebody comes back to buyers, a note that never got away goes out.
  useEffect(bringBack, []);
  return (
    <button
      aria-label={words ? undefined : `Save ${name}`}
      aria-pressed={saved}
      className={`icon-button ${styles.save} ${words ? styles.labelled : ""} ${onPicture ? styles.onPicture : ""}`}
      data-beat={pressed && saved ? "" : undefined}
      onClick={(event) => {
        // The heart may lie on a card that is one big link.
        event.preventDefault();
        event.stopPropagation();
        setPressed(true);
        markBuyer({ hidden, id, name, saved }, saved ? "NONE" : "SAVED");
      }}
      type="button"
    >
      <Icon name={saved ? "heart-filled" : "heart"} size={words ? 20 : onPicture ? 26 : 22} />
      {words ? <span className={styles.word}>{saved ? "Saved" : "Save"}<span className="visually-hidden"> {name}</span></span> : null}
    </button>
  );
}

"use client";

import { firstName } from "../../lib/person";
import { useCurrentPage } from "./current-page";
import { markBuyer, useMarks } from "./marks";
import styles from "./mine.module.css";
import { newsText } from "./words";

/** Under the name: that this person hid them, and what they have not seen yet. Mostly nothing. */
export function Mine() {
  const { page: { buyer, marks, updatedAt, was } } = useCurrentPage();
  const { hidden } = useMarks(buyer.id, marks);
  const [news, rest] = updatedAt ? newsText({ updatedAt, was, wishes: buyer.wishes }) : [];
  return (
    <>
      {news ? <span className="meta"><strong className={styles.news}>{news}</strong> {rest}</span> : null}
      {hidden ? (
        <span className="meta">
          Hidden from your results ·{" "}
          <button
            className="link"
            onClick={({ currentTarget }) => {
              // This line goes away. The keyboard goes on at the heart in the bar.
              currentTarget.closest("dialog, main")?.querySelector<HTMLElement>("[aria-pressed]")?.focus({ preventScroll: true });
              markBuyer({ hidden, id: buyer.id, name: firstName(buyer.person) }, "NONE");
            }}
            type="button"
          >
            Show again
          </button>
        </span>
      ) : null}
    </>
  );
}

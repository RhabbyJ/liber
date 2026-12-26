"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useDeciding } from "./deciding";
import styles from "./decision-bar.module.css";

/**
 * What can be decided, at the bottom of the window at every width: the hand finds it at the same place on every case. The
 * next case opens by itself, under the same hand: so in its first second the buttons take no press. A question takes their
 * place while it is open. Without a note the bar is there for the questions only.
 */
export function DecisionBar({ children, looked = false, note }: {
  children?: ReactNode;
  /** One of its buttons needs the documents to have been on the screen. */
  looked?: boolean;
  /** What pressing the main button means, or who has decided it, when and why. */
  note?: ReactNode;
}) {
  const { asked, bar, setBar, why } = useDeciding()!;
  const [isEarly, setEarly] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setEarly(false), 1_000);
    return () => clearTimeout(timer);
  }, []);
  // Nothing that has the focus lies behind it, however high it is.
  useEffect(() => {
    if (!bar) return;
    const { style } = document.documentElement;
    const watcher = new ResizeObserver(() => style.setProperty("--decision-h", `${bar.offsetHeight}px`));
    watcher.observe(bar);
    return () => { watcher.disconnect(); style.removeProperty("--decision-h"); };
  }, [bar]);

  return (
    <section
      aria-label="Decision" className={`action-bar ${styles.bar}`} data-asking={asked ? "" : undefined} hidden={!note && !asked} id="decision" ref={setBar} tabIndex={-1}
    >
      <p aria-live="polite" className={styles.note} hidden={Boolean(asked)}>{(looked && why) || note}</p>
      {children ? (
        <div
          className={styles.buttons}
          data-early={isEarly ? "" : undefined}
          hidden={Boolean(asked)}
          inert={isEarly} // before the scripts are there the browser would send a form by itself, whatever is on the screen
          onClickCapture={(event) => {
            if (!isEarly) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** For whoever comes with the keyboard: past the documents, which have a lot of buttons of their own. The page stays where it is. */
export const ToDecision = () => (
  <a className="skip-link" href="#decision" onClick={(event) => { event.preventDefault(); document.getElementById("decision")!.focus({ preventScroll: true }); }}>Go to the decision</a>
);

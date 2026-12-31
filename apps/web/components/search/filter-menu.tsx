"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { countOf } from "../../lib/format";
import { useMedia } from "../../lib/use-media";
import { Icon } from "../icon";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { Popover } from "../ui/popover";
import styles from "./filter-menu.module.css";
import { useSearch } from "./search-context";

/** A phone, also on its side: a panel under the button would have no room. */
export const PHONE = "(max-width: 639px), (max-width: 1007px) and (max-height: 500px)";

/**
 * A button of the toolbar that shows what is chosen and opens the controls for it: a panel under the button, on phones a
 * sheet. Every change counts at once, so there is nothing to apply.
 */
export function FilterMenu({ children, label, onReset, set, value, wide = false }: {
  children: ReactNode;
  label: string;
  /** Takes back what was said by hand. */
  onReset: () => void;
  /** Whether anything in here was said by hand. */
  set: boolean;
  /** What is chosen, or what the chosen home says. */
  value: ReactNode;
  wide?: boolean;
}) {
  const sheet = useMedia(PHONE);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const trigger = useRef<HTMLButtonElement>(null);
  const shown = <><span>{value || label}</span><Icon name="chevron-down" size={18} /></>;
  const named = value ? <span className="visually-hidden">{label}: </span> : null;
  const clear = set ? (
    <button
      aria-label={`Clear ${label.toLowerCase()}`}
      className={styles.clear}
      onClick={(event) => { event.currentTarget.parentElement?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true }); onReset(); }}
      type="button"
    >
      <Icon name="close" size={16} />
    </button>
  ) : null;
  const look = `${styles.filter} ${set ? styles.set : ""}`;

  if (sheet) {
    return (
      <div className={look}>
        <button aria-expanded={open} aria-haspopup="dialog" className={styles.trigger} onClick={() => setOpen(true)} ref={trigger} type="button">{named}{shown}</button>
        {clear}
        <Dialog onClose={close} open={open} title={label}>
          <Trying close={close}>
            <DialogBody>{children}</DialogBody>
            <DialogFoot><Foot onReset={onReset} set={set} /></DialogFoot>
          </Trying>
        </Dialog>
      </div>
    );
  }
  return (
    <Popover
      className={`${styles.panel} ${wide ? styles.wide : ""}`}
      label={label}
      rootClassName={look}
      trigger={(props) => <><button {...props} className={styles.trigger}>{named}{shown}</button>{clear}</>}
    >
      {(closePanel) => (
        <Trying close={closePanel}>
          <div className={styles.body}>{children}</div>
          <div className={styles.foot}><Foot onReset={onReset} set={set} /></div>
        </Trying>
      )}
    </Popover>
  );
}

/**
 * While this is on the screen, everything that is tried is one step for Back. Everything counts already, so Enter only
 * closes it, unless something was typed that makes no sense.
 */
function Trying({ children, close }: { children: ReactNode; close: () => void }) {
  const { edit } = useSearch();
  useEffect(() => {
    edit(true);
    return () => edit(false);
  }, [edit]);
  useCloseOnBack(close);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = event.currentTarget.querySelector<HTMLElement>("[aria-invalid=true]");
        if (wrong) wrong.focus(); else close();
      }}
    >
      {children}
    </form>
  );
}

/** What lies open over the page belongs to the search it was opened in, so Back to another one closes it. */
export function useCloseOnBack(close: () => void) {
  const { turn } = useSearch();
  const [openedAt] = useState(turn);
  useEffect(() => { if (turn !== openedAt) close(); }, [close, openedAt, turn]);
}

function Foot({ onReset, set }: { onReset: () => void; set: boolean }) {
  const { answer, current, fading } = useSearch();
  return (
    <>
      <button
        className={`button ghost ${set ? "" : styles.nothing}`}
        onClick={(event) => { (event.currentTarget.nextElementSibling as HTMLElement).focus({ preventScroll: true }); onReset(); }}
        type="button"
      >
        Clear
      </button>
      <button className={`button ${styles.see}`} type="submit">
        <span className={fading ? styles.fading : undefined}>{answer && (current || fading) ? `See ${countOf(answer.total, "buyer")}` : "See buyers"}</span>
      </button>
    </>
  );
}

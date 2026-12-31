"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../icon";
import { useSoftLeave } from "./leave";
import { useKeyboard, useStillTop } from "./place";
import { usePull } from "./pull";
import { useSlow } from "./sending";
import { ToastList } from "./toast";
import { isHeld, useWayOut } from "./way-out";

type Props = {
  children: ReactNode;
  /** Something in it is being sent without an <ActionForm>. It stays open for as long, as it does by itself for one of those. */
  locked?: boolean;
  /** Leave it out for a question that has to be answered: then only its own buttons lead on. */
  onClose?: () => void;
  title: string;
  wide?: boolean;
};

/**
 * A modal on the browser's own <dialog>: focus stays inside and returns to where it was, Escape and a
 * press outside close it. On phones it is a sheet from the bottom, which a finger pulls down. Body and foot are plain children:
 * use <DialogBody> and <DialogFoot>, inside a <form> when there is one. `data-focus=""` marks where to start.
 */
export function Dialog({ open, ...props }: Props & { open: boolean }) {
  // A portal, so a dialog opened from inside a form can hold a form of its own.
  return open ? createPortal(<OpenDialog {...props} />, document.body) : null;
}

function OpenDialog({ children, locked = false, onClose, title, wide = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isSlow = useSlow(locked);
  const leave = () => { if (!(locked && !isSlow) && !isHeld(ref.current)) onClose?.(); };
  const wayOut = useWayOut(ref, leave);

  useSoftLeave(ref);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // The first control gets the focus, and that is "Close". `autoFocus` comes too early: the dialog is not open yet.
    dialog?.querySelector<HTMLElement>("[data-focus]")?.focus();
    // Closing before React removes it is what hands focus back.
    return () => dialog?.close();
  }, []);
  useStillTop(ref);
  useKeyboard(ref);
  usePull(ref, onClose && leave);

  return (
    <dialog
      aria-labelledby={titleId}
      className={`dialog${wide ? " wide" : ""}`}
      data-pull={onClose ? "" : undefined}
      ref={ref}
      {...wayOut}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        {onClose ? <button aria-label="Close" className="icon-button" onClick={leave} type="button"><Icon name="close" size={22} /></button> : null}
      </div>
      {children}
      <ToastList fresh />
    </dialog>
  );
}

export function DialogBody({ children }: { children: ReactNode }) {
  return <div className="dialog-body">{children}</div>;
}

export function DialogFoot({ children }: { children: ReactNode }) {
  return <div className="dialog-foot">{children}</div>;
}

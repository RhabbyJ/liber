"use client";

import dynamic from "next/dynamic";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AskBeforeLeaving, useUnsaved } from "../homes/unsaved";
import { isQuestion, leaveAddress, pushAddress, useAddress } from "./address";
import { WriterSkeleton } from "./writer-skeleton";
import type { WriterProps } from "./writer";

const load = () => import("./writer");
// Written out here once more: only then does Next.js send its styles along with a page that begins with it.
const Writer = dynamic(() => import("./writer").then((module) => module.Writer), { loading: () => <><div className="detail-bar" /><WriterSkeleton /></> });

/** Reading or writing. A letter is read as plain text from the server; the editor is only loaded by whoever answers. */
export function Desk({ children, first = false, writer }: {
  children?: ReactNode;
  /** Nothing has been submitted yet, so there is nothing to read. */
  first?: boolean;
  /** Null for somebody who cannot write now. */
  writer: WriterProps | null;
}) {
  const address = useAddress();
  const mayEdit = writer !== null;
  const writing = mayEdit && (first || address.has("edit"));
  // Whoever can answer will probably open it: it is fetched once the page is quiet.
  useEffect(() => {
    if (!mayEdit) return;
    const later = setTimeout(() => void load(), 1_500);
    return () => clearTimeout(later);
  }, [mayEdit]);

  // The page changes under the same address, so nobody else puts the eyes and the keyboard in the right place. Whoever goes
  // back finds the letter where they left it (the browser does that), and the button they had pressed.
  const version = writer && `${writer.letterId}-${writer.sequence}`;
  const isOwn = writer?.state === "theirs";
  const isStray = !writing && (address.has("edit") || address.has("step"));
  const before = useRef({ version, writing });
  useLayoutEffect(() => {
    const { version: read, writing: wrote } = before.current;
    // One's own version went out, from here or from another device: the letter takes the place of the editor.
    const isOut = writing && wrote && isOwn && version !== read;
    if (isOut || isStray) leaveAddress({ toTop: true });
    if (isOut) return; // and comes back here without the editor
    if (wrote === writing && !isStray) return;
    before.current = { version, writing };
    const again = !writing && !isStray && version === read;
    if (!again) window.scrollTo(0, 0);
    if (!writing) (again ? shownButton() : document.querySelector<HTMLElement>("h1"))?.focus({ preventScroll: true });
  }, [isOwn, isStray, version, writing]);

  // The lender's letter can be on its way from here, whether somebody writes or only agrees.
  return <AskBeforeLeaving stays={isQuestion}>{writing ? <Writer {...writer} /> : children}</AskBeforeLeaving>;
}

/** There is one beside the letter, and on phones one in the bar at the bottom. */
const shownButton = () => Array.from(document.querySelectorAll<HTMLElement>("[data-edit]")).find((button) => button.getClientRects().length);

/** Opens the editor on this page, without asking the server. */
export function EditButton({ children, className }: { children: ReactNode; className: string }) {
  const { leave } = useUnsaved();
  const prepare = () => void load();
  return <button className={className} data-edit onClick={() => leave(() => pushAddress("?edit"))} onFocus={prepare} onPointerEnter={prepare} type="button">{children}</button>;
}

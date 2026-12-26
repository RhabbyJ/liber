"use client";

import { FILE_RULES } from "@liber/validators";
import { useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { MAX_PAGES, type PhotoPage } from "../../lib/photo-pages";
import { Icon } from "../icon";
import { useRefocus } from "../saved/use-refocus";
import { WayOut } from "../ui/form";
import styles from "./document-upload.module.css";
import { useDocument, type DocumentPurpose } from "./use-document";
import { useFileDrop } from "./use-file-drop";

/** Without naming HEIC: an iPhone that finds it here hands over its originals, which older ones cannot open themselves. Otherwise it makes a JPG. */
const PHOTOS = "image/*";

type Props = {
  /** The document that was sent before and still counts, for its owner to look at or replace. */
  current?: { id: string; name: string } | null;
  hint?: ReactNode;
  label: string;
  /** What several photos are called once they are one PDF. */
  name?: string;
  /** True from the moment something is chosen until it is stored or given up. */
  onBusy?: (busy: boolean) => void;
  purpose: DocumentPurpose;
  /** The button that takes `current` back, beside "Replace". The box is empty again when `current` is. */
  remove?: ReactNode;
};

/**
 * One private document, always of exactly one kind: a PDF is sent as soon as it is chosen, photos of its pages are
 * collected first. The button on the right stays the same one from beginning to end, so the keyboard never loses its place.
 */
export function DocumentUpload({ current = null, hint = "PDF or photos, up to 20 MB", label, name = label, onBusy, purpose, remove }: Props) {
  const { cancel, checking, choose, id, pages, problem, reading, removePage, send, sending, stored } = useDocument({ current, name, onBusy, purpose });
  const drop = useFileDrop(choose);
  const [byCamera, setByCamera] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  /** When "Upload" was pressed. The second half of a double click on it is no "Cancel". */
  const sentAt = useRef(-Infinity);

  const count = pages.length + reading;
  const collecting = !sending && count > 0;
  const again = problem?.again ?? false;
  const failed = !sending && !collecting && problem !== null;
  const waits = checking || reading > 0;
  const describedBy = `${id}-label ${id}-text`;
  const input = {
    hidden: true,
    onChange: ({ currentTarget }: ChangeEvent<HTMLInputElement>) => {
      setByCamera(currentTarget === cameraRef.current);
      choose(Array.from(currentTarget.files ?? []));
      currentTarget.value = "";
    },
    type: "file",
  };

  /** For a button that is gone once it has been pressed. */
  function andBack(run: () => void) {
    mainRef.current?.focus({ preventScroll: true });
    run();
  }

  function press() {
    if (waits) return;
    if (sending) { if (performance.now() - sentAt.current > 500) cancel(); }
    else if (collecting) { sentAt.current = performance.now(); send(); }
    else fileRef.current?.click();
  }

  return (
    <div className={styles.room}>
      <div className={styles.box} data-over={drop.over || undefined} data-stored={stored ? "" : undefined} {...drop.props}>
        <span aria-hidden="true" className={styles.icon} data-done={stored ? "" : undefined}><Icon name={stored ? "check" : "doc"} size={24} /></span>
        <div className={styles.text}>
          <strong id={`${id}-label`}>{label}</strong>
          <div className={styles.note} id={`${id}-text`}>
            {drop.over ? "Drop it here"
              : collecting ? (count > 1 ? `${count} pages, uploaded as one PDF` : "More than one page? Add them all, then upload.")
                : stored || sending || failed ? <span className={styles.name}>{(stored ?? sending ?? problem)!.name}</span> : hint}
          </div>
          {sending ? (
            <div className={styles.progress}>
              <progress aria-label={`${label}: ${sending.name}`} max={1} value={checking ? undefined : sending.part} />
              <span>{checking ? "Checking" : `${Math.floor(sending.part * 100)}%`}</span>
            </div>
          ) : null}
          <div aria-live="polite" className={styles.said}>
            {checking ? <span className="visually-hidden">Checking the file</span> : null}
            {stored ? <span className={styles.stored}><span>Uploaded</span><a className="link" href={`/api/documents/${stored.id}`} rel="noreferrer" target="_blank">View<span className="visually-hidden"> {stored.name}</span></a></span> : null}
            {problem && !sending ? (
              <p className="field-error">
                <Icon name="info" size={16} />
                <span>{problem.name && !(failed && !stored) ? `${problem.name}: ` : null}{problem.message} <WayOut code={problem.code} /></span>
              </p>
            ) : null}
          </div>
          {collecting ? (
            <Pages
              onAdd={() => (byCamera ? cameraRef : fileRef).current?.click()}
              onRemove={(page) => (count === 1 ? andBack(() => removePage(page)) : removePage(page))}
              pages={pages}
              reading={reading}
            />
          ) : null}
        </div>
        <div className={styles.actions}>
          {failed && again ? <button className="button secondary sm" onClick={() => andBack(send)} type="button">Try again</button> : null}
          {collecting ? <button className="button ghost sm" onClick={() => andBack(cancel)} type="button">Cancel</button> : null}
          {stored && stored.id === current?.id ? remove : null}
          {!sending && !collecting && !stored && !again ? <button aria-describedby={describedBy} className={`button secondary sm ${styles.camera}`} onClick={() => cameraRef.current?.click()} type="button">Take photo</button> : null}
          <button
            aria-describedby={describedBy}
            aria-disabled={waits || undefined}
            className="button secondary sm"
            data-busy={waits ? "" : undefined}
            onClick={press}
            ref={mainRef}
            type="button"
          >
            {sending ? "Cancel" : collecting ? (again ? "Try again" : "Upload") : stored ? "Replace" : failed ? "Choose another file" : "Choose file"}
          </button>
        </div>
        <input {...input} accept={collecting ? PHOTOS : `${FILE_RULES.document.types.join(",")},${PHOTOS}`} aria-label={label} multiple ref={fileRef} />
        <input {...input} accept="image/*" aria-label={`${label}, camera`} capture="environment" ref={cameraRef} />
      </div>
    </div>
  );
}

/** The photos so far, each one a page. */
function Pages({ onAdd, onRemove, pages, reading }: { onAdd: () => void; onRemove: (id: string) => void; pages: PhotoPage[]; reading: number }) {
  const ids = useMemo(() => pages.map(({ id }) => id), [pages]);
  const { list } = useRefocus<HTMLUListElement>(ids);
  return (
    <ul {...list} className={styles.pages}>
      {pages.map(({ height, id, preview, width }, index) => (
        <li data-id={id} key={id} style={{ aspectRatio: `${width} / ${height}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small copy made in this browser */}
          <img alt={`Page ${index + 1}`} src={preview} />
          <button aria-label={`Remove page ${index + 1}`} className={styles.remove} onClick={() => onRemove(id)} type="button"><Icon name="close" size={16} /></button>
        </li>
      ))}
      {Array.from({ length: reading }, (_, index) => <li className="skeleton" key={index} />)}
      {pages.length + reading < MAX_PAGES ? <li><button className={styles.add} onClick={onAdd} type="button"><Icon name="plus" size={20} />Add page</button></li> : null}
    </ul>
  );
}

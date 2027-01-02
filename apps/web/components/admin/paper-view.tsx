"use client";

import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { currentPerson, PERSON_HEADER } from "../../lib/whose-tab";
import type { Paper } from "../../server/verification/paper";
import { Icon } from "../icon";
import { Skeleton } from "../ui/feedback";
import { Ago } from "../ui/time";
import { useDeciding, type PaperState } from "./deciding";
import styles from "./paper-view.module.css";
import { PictureView } from "./picture-view";

type Loaded = { problem: string } | { url: string } | null;

/** Computers show a PDF inside of a page, with its own zoom and pages. Phones and tablets show its first page at most. */
const showsPdf = () => navigator.pdfViewerEnabled && !window.matchMedia("(pointer: coarse)").matches;
const never = () => () => undefined;

/**
 * One private document, with what it has to show above it. It is read once, for whoever opened the page, and every
 * reading is written down (GET /api/documents/[documentId]). It tells the page when it can be seen.
 */
export function PaperView({ children, letter, paper, title, titled = true }: {
  /** What to look for. */
  children: ReactNode;
  /** The key that goes into the document, see keys.tsx. */
  letter?: string;
  paper: Paper | null;
  title: string;
  /** Leave the title out where the page itself has it already. */
  titled?: boolean;
}) {
  const id = paper?.id;
  const inside = useSyncExternalStore(never, showsPdf, () => null);
  // Null until the browser has said what it can do.
  const wanted = paper && (paper.kind === "PICTURE" || (paper.kind === "PDF" ? inside : false));
  const { again, loaded } = useFile(wanted ? paper.id : null);
  const url = loaded && "url" in loaded ? loaded.url : null;
  /** What has been drawn, or the document that was opened beside this page. */
  const [seen, setSeen] = useState<string>();
  const [broken, setBroken] = useState<string>();
  const isGone = paper?.kind === "GONE";
  const state: PaperState = isGone ? "failed" : wanted === false ? (seen === id ? "shown" : "away") : loaded && (!url || broken === url) ? "failed" : url && seen === url ? "shown" : "loading";
  const tell = useDeciding()?.tell;
  // Together with what is drawn: "Approve", pressed as soon as the document is there, would do nothing otherwise.
  useLayoutEffect(() => {
    if (id) tell?.(id, state);
    return () => { if (id) tell?.(id, "shut"); };
  }, [id, state, tell]);

  const file = paper ? { href: fileOf(paper.id), onClick: () => { if (wanted === false) setSeen(paper.id); }, rel: "noopener", target: "_blank" } : null;
  return (
    <section className={styles.paper} data-asking={paper && wanted === null ? "" : undefined} data-paper={paper ? state : ""}>
      <header className={styles.head} data-plain={titled ? undefined : ""}>
        <div>
          <h2 className={titled ? undefined : "visually-hidden"}>{title}</h2>
          {paper ? <p className="meta"><span className={styles.name}>{paper.name ?? "Without a name"}</span><span>Sent <Ago at={paper.sentAt} sentence /></span></p> : null}
        </div>
        {file && !isGone && wanted !== false ? <a aria-label={`${title} in a new tab`} className="icon-button" title="Open in a new tab" {...file}><Icon name="external" size={20} /></a> : null}
      </header>
      <div className={styles.check}>{children}</div>
      <div className={styles.view} data-short={!paper || wanted === false || (loaded && !url) ? "" : undefined}>
        {!paper || !file ? <Notice>Not sent yet</Notice>
          : isGone ? <Notice>This file was deleted, because nobody needs it anymore. What was decided on it stays.</Notice>
          : wanted === false ? <Notice action={<a aria-keyshortcuts={letter} className="button secondary" {...file}>Open</a>}>{paper.kind === "PDF" ? "This device can't show PDFs here." : "This file can't be shown here."}</Notice>
            : !loaded ? <div aria-busy="true" className={styles.loading} role="status"><span className="visually-hidden">Loading {title}</span><Skeleton height="100%" radius={0} /></div>
              : "problem" in loaded ? <Notice action={<button className="button secondary" onClick={again} type="button">Try again</button>}>{loaded.problem}</Notice>
                : paper.kind === "PDF" ? <Pdf letter={letter} onShown={() => setSeen(loaded.url)} title={title} url={loaded.url} />
                  : <PictureView alt={title} letter={letter} onFailed={() => setBroken(loaded.url)} onShown={() => setSeen(loaded.url)} url={loaded.url} />}
      </div>
    </section>
  );
}

const fileOf = (id: string) => `/api/documents/${encodeURIComponent(id)}`;

function Notice({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return <div className={styles.notice}><p>{children}</p>{action}</div>;
}

/** The browser's own way to show it. Whatever is pressed in there stays in there: Shift+Tab leads out again. */
function Pdf({ letter, onShown, title, url }: { letter?: string; onShown: () => void; title: string; url: string }) {
  return <iframe aria-keyshortcuts={letter} className={styles.pdf} onLoad={onShown} src={`${url}#view=FitH&navpanes=0`} title={title} />;
}

/** The file as an address of this page only. It is gone when the page is left. */
function useFile(id: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>(null);

  useEffect(() => {
    if (!id) return;
    const leaving = new AbortController();
    let url = "";
    async function read() {
      const response = await fetch(fileOf(id!), { cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() }, signal: leaving.signal });
      if (!response.ok) {
        const answer = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(answer?.error ?? "This document didn't load.");
      }
      url = URL.createObjectURL(await response.blob());
      setLoaded({ url });
    }
    read().catch((error: Error) => {
      if (leaving.signal.aborted) return;
      const isLost = error instanceof TypeError;
      setLoaded({ problem: isLost ? (navigator.onLine ? "LiberDoor didn't answer." : "You're offline.") : error.message });
      if (isLost) addEventListener("online", () => setAttempt((count) => count + 1), { once: true, signal: leaving.signal });
    });
    return () => {
      leaving.abort();
      if (url) URL.revokeObjectURL(url);
      setLoaded(null);
    };
  }, [attempt, id]);

  return { again: () => setAttempt((count) => count + 1), loaded };
}

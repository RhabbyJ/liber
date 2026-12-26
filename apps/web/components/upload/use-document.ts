import type { UploadPurpose } from "@liber/validators";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createUpload, UploadError, withKnownType, type Uploaded } from "../../lib/direct-upload";
import { countOf } from "../../lib/format";
import { fileOf, MAX_PAGES, readPage, whatIsMissing, type PhotoPage } from "../../lib/photo-pages";
import { useUnsaved } from "../homes/unsaved";

/** What it proves, and for whom. */
export type DocumentPurpose = Exclude<UploadPurpose, { kind: "PHOTO" }>;
type Stored = { id: string; name: string };
type Problem = { again: boolean; code: string; message: string; /** The file it is about, "" for all of them. */ name: string };
type State = {
  /** Stored since the page was loaded. */
  done: Stored | null;
  /** Photos that together become one document. */
  pages: PhotoPage[];
  problem: Problem | null;
  /** Photos that are still being opened. */
  reading: number;
  sending: { name: string; /** From 0 to 1. After 1 the server looks into it. */ part: number } | null;
  /** Photos of the last choice that did not become a page: how many were too many, and what the others are called. */
  tooMany: number;
  unreadable: string[];
};

const EMPTY: State = { done: null, pages: [], problem: null, reading: 0, sending: null, tooMany: 0, unreadable: [] };
/** What goes away without this page noticing. It then goes on by itself. */
const GOES_ON = ["CONNECTION", "SIGNED_OUT"];

type Options = {
  current: Stored | null;
  name: string;
  onBusy?: (busy: boolean) => void;
  purpose: DocumentPurpose;
};

/** One document on its way: a PDF goes at once, photos wait until they are all there. */
export function useDocument({ current, name: title, onBusy, purpose }: Options) {
  const [state, setState] = useState(EMPTY);
  const [known, setKnown] = useState(current?.id);
  const id = useId();
  const router = useRouter();
  const { keep } = useUnsaved();
  const change = (next: Partial<State>) => setState((now) => ({ ...now, ...next }));
  /** The file that is sent. Called again it goes on where it stopped. */
  const upload = useRef<{ name: string; send: () => Promise<Uploaded>; stop: AbortController } | null>(null);
  /** Photos of an earlier choice are still being opened after it was given up. */
  const choice = useRef(0);

  const { done, pages, reading, sending, tooMany, unreadable } = state;
  const missing = whatIsMissing(unreadable, tooMany);
  /** What went wrong last. Without that, what is missing is said for as long as the box is open. */
  const problem = state.problem ?? (missing && { again: false, code: "BAD_FILE", ...missing });
  const checking = sending !== null && sending.part >= 1;
  const collecting = pages.length + reading > 0;
  /** Held up by something that passes. It is still on its way. */
  const waits = problem !== null && GOES_ON.includes(problem.code);
  const held = sending || waits ? "sending" : collecting ? "typed" : null;

  // The page has caught up: it knows this document, or that somebody has refused it since.
  if (current?.id !== known) {
    setKnown(current?.id);
    if (done) change({ done: null });
  }

  useEffect(() => {
    keep(id, held);
    return () => keep(id, null);
  }, [held, id, keep]);
  const tell = useEffectEvent((busy: boolean) => onBusy?.(busy));
  const busy = held !== null;
  useEffect(() => {
    if (!busy) return;
    tell(true);
    return () => tell(false);
  }, [busy]);
  useEffect(() => () => { choice.current = -1; upload.current?.stop.abort(); }, []);

  // The connection is back, or somebody has logged in again in another tab.
  const goOn = useEffectEvent(() => { if (waits && navigator.onLine && !document.hidden) void send(); });
  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined;
    // Two of these can come at the same time, and a phone does not send every one of them.
    const listener = () => { clearTimeout(soon); soon = setTimeout(() => goOn(), 100); };
    for (const moment of ["focus", "online"]) window.addEventListener(moment, listener);
    document.addEventListener("visibilitychange", listener);
    return () => {
      clearTimeout(soon);
      for (const moment of ["focus", "online"]) window.removeEventListener(moment, listener);
      document.removeEventListener("visibilitychange", listener);
    };
  }, []);

  function stop() {
    upload.current?.stop.abort();
    upload.current = null;
  }

  function choose(chosen: File[]) {
    if (!chosen.length || checking) return;
    const files = chosen.map(withKnownType);
    if (!files.some(({ type }) => type === "application/pdf")) { void addPages(files); return; }
    const isOpen = !sending && collecting;
    if (files.length === 1 && !isOpen) {
      stop();
      setState(EMPTY);
      void send(files[0]);
      return;
    }
    const mixed = { again: false, code: "BAD_FILE", message: "Choose one PDF or several photos, not both." };
    if (isOpen) { change({ problem: { ...mixed, name: "" } }); return; }
    stop();
    setState({ ...EMPTY, problem: { ...mixed, name: countOf(files.length, "file") } });
  }

  async function addPages(files: File[]) {
    // Whatever was on its way is replaced, or it had fewer pages.
    stop();
    const chosen = files.slice(0, MAX_PAGES - pages.length - reading);
    const mine = choice.current;
    setState((now) => {
      // Whoever chooses again has read what was missing, unless those photos are still being opened.
      const before = now.reading ? now : EMPTY;
      return {
        ...EMPTY, pages: now.pages, reading: now.reading + chosen.length, tooMany: before.tooMany + files.length - chosen.length, unreadable: before.unreadable,
      };
    });
    // One after the other: a phone cannot hold many large pictures at the same time.
    for (const file of chosen) {
      const page = await readPage(file).catch(() => null);
      if (mine !== choice.current) return;
      setState((now) => ({ ...now, reading: now.reading - 1, ...(page ? { pages: [...now.pages, page] } : { unreadable: [...now.unreadable, file.name] }) }));
    }
  }

  /** Sends this file, the photos, or once more what did not get through. */
  async function send(file?: File) {
    const name = file?.name ?? upload.current?.name ?? (pages.length === 1 ? pages[0]!.name : `${title}.pdf`);
    change({ done: null, problem: null, sending: { name, part: 0 } });
    if (!upload.current) {
      const stop = new AbortController();
      const onProgress = (part: number) => { if (!stop.signal.aborted) change({ sending: { name, part } }); };
      let run: (() => Promise<Uploaded>) | undefined;
      const send = async () => {
        run ??= createUpload({ file: file ?? await fileOf(pages, title), name, onProgress, purpose, signal: stop.signal });
        return run();
      };
      upload.current = { name, send, stop };
    }
    const { send: run, stop: { signal } } = upload.current;
    try {
      const result = await run();
      if (signal.aborted) return;
      if (!("documentId" in result)) throw new UploadError("This file could not be sent.");
      upload.current = null;
      setState({ ...EMPTY, done: { id: result.documentId, name } });
      router.refresh();
    } catch (error) {
      if (!signal.aborted) change({ problem: problemOf(error, pages.length ? "" : name), sending: null });
    }
  }

  return {
    /** Stops sending; photos are still in the box then. A second time it empties the box. */
    cancel() {
      stop();
      if (sending && pages.length) { change({ problem: null, sending: null }); return; }
      choice.current += 1;
      setState(EMPTY);
    },
    checking,
    choose,
    id,
    pages,
    problem,
    reading,
    removePage(page: string) {
      stop();
      setState((now) => {
        const left = now.pages.filter(({ id }) => id !== page);
        return left.length || now.reading ? { ...now, pages: left, problem: null } : EMPTY;
      });
    },
    send: () => void send(),
    sending,
    /** What is there and stays there until another one has arrived. */
    stored: held || problem?.again ? null : done ?? current,
  };
}

function problemOf(error: unknown, name: string): Problem {
  const { again, code, message } = error instanceof UploadError ? error : new UploadError("This file could not be sent. Try again.", { again: true });
  // The link beside it says "Log in".
  return { again, code, message: code === "SIGNED_OUT" ? "You're logged out." : message, name };
}

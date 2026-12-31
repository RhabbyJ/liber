import { fileProblem, ruleFor, type UploadPurpose } from "@liber/validators";
import { deadline } from "./deadline";
import type { HomePhoto } from "./home-facts";
import { passes } from "./refusals";
import { currentPerson, PERSON_HEADER } from "./whose-tab";

/** A photo as its owner sorts it: photos show from the lowest number to the highest. */
export type SavedPhoto = HomePhoto & { order: number };
/** What came of an upload. */
export type Uploaded = { documentId: string } | { photo: SavedPhoto };

const TRIES = 4;
/** Seconds to wait before the second, third and fourth try. */
const PAUSES = [1, 3, 8];
const ANSWER_MS = 60_000;
/** A connection that moves nothing for this long is dead, whatever the browser believes. */
const STALLED_MS = 30_000;

/** Why a file was not taken, in words for the person. */
export class UploadError extends Error {
  /** The same file may work when it is sent again. */
  readonly again: boolean;
  readonly code: string;

  constructor(message: string, { again = false, code = "FAILED" }: { again?: boolean; code?: string } = {}) {
    super(message);
    this.name = "UploadError";
    this.again = again;
    this.code = code;
  }
}

type Options = {
  file: Blob;
  /** The upload to go on with, for a file that is known again. Otherwise it is a new one. */
  id?: string;
  name: string;
  /** From 0 to 1. After 1 the server still looks into the file. */
  onProgress?: (part: number) => void;
  /** The place of a photo among the others. */
  order?: number;
  purpose: UploadPurpose;
  signal?: AbortSignal;
};

/**
 * Sends one file: asks for an address, sends the bytes there, and has them checked. Whatever gets lost on the way, a
 * lost answer included, is tried again under the same id, so nothing ever arrives twice. Call the function it returns
 * again for "Try again": it goes on where it stopped.
 */
export function createUpload({ file, id: known, name, onProgress = () => {}, order, purpose, signal }: Options): () => Promise<Uploaded> {
  let id = known ?? crypto.randomUUID();
  return async () => {
    const problem = fileProblem(ruleFor(purpose), file);
    if (problem) throw new UploadError(problem, { code: "BAD_FILE" });
    for (let tries = 1; ; tries += 1) {
      try {
        const started = await ask<{ done?: Uploaded; url?: string | null }>("/api/uploads", { id, name, purpose, size: file.size, type: file.type }, signal);
        if (started.done) return started.done;
        if (started.url) await send(started.url, file, onProgress, signal);
        onProgress(1);
        return await ask<Uploaded>(`/api/uploads/${id}/finish`, { order }, signal);
      } catch (error) {
        if (!(error instanceof UploadError) || tries === TRIES || signal?.aborted) throw error;
        if (error.code === "UPLOAD_GONE") { id = crypto.randomUUID(); continue; }
        if (!["CONNECTION", "FAILED", "UPLOAD_MISSING"].includes(error.code) || !navigator.onLine) throw error;
        await pause(PAUSES[tries - 1]!, signal);
      }
    }
  };
}

async function ask<T>(address: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(address, {
    body: JSON.stringify(body), headers: { "Content-Type": "application/json", [PERSON_HEADER]: currentPerson() }, method: "POST",
    signal: deadline(ANSWER_MS, signal),
  }).catch(() => null);
  const answer = await response?.json().catch(() => null) as { code?: string; error?: string } | null | undefined;
  if (signal?.aborted) throw cancelled();
  if (!response || !answer) throw lostConnection();
  if (response.ok) return answer as T;
  const { code = "FAILED", error = "This file could not be sent. Try again." } = answer;
  throw new UploadError(error, { again: passes(code) || ["SIGNED_OUT", "UPLOAD_GONE", "UPLOAD_MISSING"].includes(code), code });
}

/** XMLHttpRequest, because fetch() cannot tell how much has been sent. */
function send(address: string, file: Blob, onProgress: (part: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stalled: ReturnType<typeof setTimeout>;
    const alive = () => { clearTimeout(stalled); stalled = setTimeout(() => request.abort(), STALLED_MS); };
    const cancel = () => request.abort();
    request.open("PUT", address);
    request.setRequestHeader("Content-Type", file.type);
    request.upload.onprogress = ({ lengthComputable, loaded, total }) => { alive(); if (lengthComputable) onProgress(loaded / total); };
    request.onloadend = () => {
      clearTimeout(stalled);
      signal?.removeEventListener("abort", cancel);
      if (signal?.aborted) return reject(cancelled());
      // It arrived the first time and only the answer was lost.
      if (request.status === 200 || request.status === 409 || request.responseText.includes('"409"')) return resolve();
      if (request.status === 413 || request.status === 415 || /"41[35]"/.test(request.responseText)) return reject(new UploadError("This file can't be stored. Use a smaller JPG, PNG or PDF.", { code: "BAD_FILE" }));
      reject(lostConnection());
    };
    signal?.addEventListener("abort", cancel);
    alive();
    request.send(file);
  });
}

const lostConnection = () => new UploadError(
  navigator.onLine ? "The connection was lost. Try again." : "You're offline. It goes on when you're connected again.", { again: true, code: "CONNECTION" },
);
const cancelled = () => new UploadError("Cancelled.", { again: true, code: "CANCELLED" });

function pause(seconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, seconds * 1000);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

const BY_ENDING: Record<string, string> = { jpeg: "image/jpeg", jpg: "image/jpeg", pdf: "application/pdf", png: "image/png", webp: "image/webp" };

/** Some systems hand over files without a kind, or call a JPG "image/jpg". The ending says it then. */
export function withKnownType(file: File): File {
  const type = BY_ENDING[file.type.replace("image/", "")] ?? (file.type || BY_ENDING[file.name.split(".").at(-1)!.toLowerCase()] || "");
  return type === file.type ? file : new File([file], file.name, { type });
}

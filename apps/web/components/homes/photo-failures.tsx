import { useMemo } from "react";
import type { createPhotoQueue, PhotoUpload } from "../../lib/property-photo-queue";
import { Icon } from "../icon";
import { useRefocus } from "../saved/use-refocus";
import styles from "./photos.module.css";

/** The files that were not taken, each with its reason. */
export function PhotoFailures({ failed, onLast, queue: { drop, retry } }: {
  failed: PhotoUpload[];
  /** The last one goes, and the keyboard needs another place. */
  onLast: () => void;
  queue: Pick<ReturnType<typeof createPhotoQueue>, "drop" | "retry">;
}) {
  const ids = failed.map(({ id }) => id).join();
  const { list } = useRefocus<HTMLDivElement>(useMemo(() => ids.split(","), [ids]));
  const last = (run: () => void) => { run(); onLast(); };
  const one = (run: () => void) => (failed.length > 1 ? run() : last(run));
  return (
    <div {...list} className="rows" role="alert">
      {failed.map(({ error, id, name, preview }) => (
        <div className={`row ${styles.failed}`} data-id={id} key={id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small copy made in this browser */}
          {preview ? <img alt="" src={preview} /> : <span className={styles.noPicture}><Icon name="image" size={24} /></span>}
          <div className={styles.reason}>
            <div className="row-text"><strong>{name}</strong><span className="field-error">{error?.message}</span></div>
            {error?.again ? <button className="button secondary sm" onClick={() => one(() => retry(id))} type="button">Try again</button> : null}
          </div>
          <button aria-label={`Remove ${name}`} className="icon-button" onClick={() => one(() => drop([id]))} type="button"><Icon name="close" size={20} /></button>
        </div>
      ))}
      {failed.length > 1 ? (
        <div className={`row ${styles.all}`}>
          <button className="button ghost sm" onClick={() => last(() => drop(failed.map(({ id }) => id)))} type="button">Remove all</button>
          {failed.filter(({ error }) => error?.again).length > 1 ? <button className="button secondary sm" onClick={() => last(retry)} type="button">Try all again</button> : null}
        </div>
      ) : null}
    </div>
  );
}

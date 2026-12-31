"use client";

import { FILE_RULES, MAX_PHOTOS } from "@liber/validators";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SavedPhoto } from "../../lib/direct-upload";
import { countOf } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { moved, placeOf } from "../../lib/property-sorting";
import { needsLogin } from "../../lib/refusals";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { useRefocus } from "../saved/use-refocus";
import { Alert } from "../ui/feedback";
import { DangerButton, Refusal } from "../ui/form";
import { useFileDrop } from "../upload/use-file-drop";
import part from "./part.module.css";
import type { HomeTarget } from "./part";
import { PhotoDialog } from "./photo-dialog";
import { PhotoFailures } from "./photo-failures";
import { PhotoTile, UploadTile } from "./photo-tile";
import styles from "./photos.module.css";
import { useUnsaved } from "./unsaved";
import { usePhotos } from "./use-photos";
import { useSorting } from "./use-sorting";

/** Without naming HEIC, see document-upload.tsx. */
const PHOTO_TYPES = "image/*";

/** The photos of a home: many at once, sorted by hand or with the keys, each change saved by itself. */
export function Photos({ home, saved, target }: { home: Pick<HomeFacts, "id" | "type">; saved: SavedPhoto[]; target: HomeTarget }) {
  const { add, caption, notice, photos, queue, remove, sort, uploads } = usePhotos(saved, target);
  const [open, setOpen] = useState<{ atCaption: boolean; id: string } | null>(null);
  /** Several at once, to delete them. Null while nobody chooses. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const choosing = chosen !== null;
  const { keep } = useUnsaved();
  useLayoutEffect(() => {
    keep("choosing", choosing ? "busy" : null);
    return () => keep("choosing", null);
  }, [choosing, keep]);
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const drop = useFileDrop(add);
  const ids = useMemo(() => photos.map(({ id }) => id), [photos]);

  const put = (id: string, to: number) => {
    const from = ids.indexOf(id);
    if (from < 0 || from === to) return;
    sort(moved(ids, from, to));
    setSaid(to === 0 ? "This is the cover now." : `Photo moved to place ${to + 1} of ${ids.length}.`);
  };
  const { ghost, grid, held, onClickCapture, onKeyDown, onPointerDown, ...sorting } = useSorting({ ids, onSort: put });

  const failed = uploads.items.filter(({ state }) => state === "failed");
  const onTheirWay = uploads.items.filter(({ state }) => state !== "failed");
  const total = photos.length + onTheirWay.length;
  const tiles = [...ids, ...onTheirWay.map(({ id }) => id)].join();
  const { list } = useRefocus<HTMLDivElement>(useMemo(() => tiles.split(","), [tiles]));
  const openIndex = photos.findIndex(({ id }) => id === open?.id);
  const going = photos.filter(({ id }) => chosen?.includes(id));
  const choose = () => input.current?.click();
  const toHeading = () => heading.current?.focus({ preventScroll: true });
  const stopChoosing = () => { setChosen(null); setSaid(""); toHeading(); };

  // The photo that was opened, or the last one of all, is gone, and with it the place the keyboard would go back to.
  const before = useRef({ shown: open?.id, total });
  useEffect(() => {
    const { shown, total: had } = before.current;
    before.current = { shown: open?.id, total };
    if (!(shown && !open) && !(had && !total)) return;
    if (document.activeElement !== document.body) return;
    (list.ref.current?.querySelector<HTMLElement>(`[data-id="${shown}"] button`) ?? heading.current)?.focus({ preventScroll: true });
  }, [list.ref, open, total]);

  return (
    <section
      aria-labelledby="photos-title"
      className={`section ${part.part} ${styles.photos}`}
      data-over={drop.over || undefined}
      id="photos"
      onKeyDown={(event) => { if (chosen && event.key === "Escape") stopChoosing(); }}
      {...drop.props}
    >
      <div className={styles.head}>
        <h2 id="photos-title" ref={heading} tabIndex={-1}>Photos</h2>
        {photos.length ? <span className={`soft ${styles.count}`}>{photos.length}<span> of {MAX_PHOTOS}</span></span> : null}
        {chosen ? null : (
          <div className={styles.tools}>
            {photos.length > 1 ? <button className="button ghost sm" onClick={() => { setChosen([]); setSaid("Choose photos to delete."); toHeading(); }} type="button">Select</button> : null}
            {total && total < MAX_PHOTOS ? <button className="button secondary sm" onClick={choose} type="button"><Icon name="plus" size={18} />Add photos</button> : null}
          </div>
        )}
      </div>
      <input accept={PHOTO_TYPES} aria-label="Add photos" hidden multiple onChange={(event) => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }} ref={input} type="file" />

      {uploads.paused && needsLogin(uploads.paused.code) ? <Refusal refusal={{ ...uploads.paused, ok: false }} />
        : uploads.paused ? <Alert action={<button className="button secondary sm" onClick={queue.resume} type="button">Go on</button>} live title={`${countOf(onTheirWay.length, "photo")} waiting.`} tone="wait">{uploads.paused.message}</Alert> : null}
      {notice ? <Alert live tone="wait">{notice}</Alert> : null}
      {failed.length ? <PhotoFailures failed={failed} onLast={toHeading} queue={queue} /> : null}

      {total ? (
        <div {...list} className={styles.frame}>
          <ul
            className={styles.grid}
            data-held={held?.by}
            onBlur={(event) => {
              const tile = event.target.closest("[data-moving]");
              if (tile && !(event.relatedTarget instanceof Node && tile.contains(event.relatedTarget))) sorting.drop(true);
            }}
            onClickCapture={onClickCapture}
            onKeyDown={onKeyDown}
            ref={grid}
          >
            {photos.map((photo, index) => {
              const { id } = photo;
              return (
                <PhotoTile
                  count={photos.length}
                  home={home}
                  index={index}
                  key={id}
                  moving={held?.by === "keys" && held.from === index}
                  onCaption={() => setOpen({ atCaption: true, id })}
                  onCover={() => put(id, 0)}
                  onDelete={() => remove([photo])}
                  onDrop={() => sorting.drop(true)}
                  onOpen={() => setOpen({ atCaption: false, id })}
                  onPick={() => { setSaid(""); sorting.pick(id); }}
                  onPointerDown={(event) => onPointerDown(event, id)}
                  onSelect={() => setChosen((now) => (now?.includes(id) ? now.filter((one) => one !== id) : [...now ?? [], id]))}
                  onStep={sorting.step}
                  photo={photo}
                  place={held ? placeOf(index, held.from, held.to) : index}
                  selected={chosen ? chosen.includes(id) : undefined}
                  taken={held?.by === "hand" && held.from === index}
                />
              );
            })}
            {onTheirWay.map((upload, index) => <UploadTile key={upload.id} place={photos.length + index} queue={queue} upload={upload} />)}
          </ul>
        </div>
      ) : (
        <div className={styles.none}>
          <Icon name="image" size={36} strokeWidth={1.4} />
          <p className={styles.byHand}>Drop photos here</p>
          <button className="button secondary" onClick={choose} type="button">Add photos</button>
          <span className="meta">{FILE_RULES.photo.accepted}, many at once</span>
        </div>
      )}
      {photos.length > 1 && !chosen ? <p className="meta"><span className={styles.byHand}>Drag a photo to move it.</span><span className={styles.byTouch}>Hold a photo to move it.</span> The first one is the cover.</p> : null}
      <span aria-live="polite" className="visually-hidden">{held?.by === "keys" ? `Place ${held.to + 1} of ${photos.length}.${held.to === held.from ? " Use the arrow keys, or Earlier and Later, then Done." : ""}` : said}</span>

      {chosen ? (
        <div className={`action-bar ${part.save}`}>
          <button className="button secondary" onClick={stopChoosing} type="button">Cancel</button>
          <DangerButton disabled={!going.length} onClick={() => { remove(going); stopChoosing(); }}>{going.length ? `Delete ${going.length}` : "Delete"}</DangerButton>
        </div>
      ) : null}
      {held?.by === "hand" ? <div aria-hidden="true" className={styles.ghost} ref={ghost}><HomePhotoView home={home} photo={photos[held.from]} sizes="240px" /></div> : null}
      {open && openIndex >= 0 ? (
        <PhotoDialog
          atCaption={open.atCaption}
          home={home}
          index={openIndex}
          onCaption={caption}
          onClose={() => setOpen(null)}
          onCover={({ id }) => put(id, 0)}
          onDelete={(photo) => {
            const next = photos[openIndex + 1] ?? photos[openIndex - 1];
            setOpen(next ? { atCaption: false, id: next.id } : null);
            remove([photo]);
          }}
          onIndex={(index) => setOpen({ atCaption: false, id: photos[index]!.id })}
          photos={photos}
        />
      ) : null}
    </section>
  );
}

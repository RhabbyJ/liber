"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import type { SavedPhoto } from "../../lib/direct-upload";
import type { HomeFacts } from "../../lib/home-facts";
import { isTiny } from "../../lib/property-photo-list";
import type { createPhotoQueue, PhotoUpload } from "../../lib/property-photo-queue";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Popover } from "../ui/popover";
import styles from "./photos.module.css";

type Home = Pick<HomeFacts, "id" | "type">;
type Props = {
  count: number;
  home: Home;
  /** Its own place, before anything is let go. */
  index: number;
  moving: boolean;
  onCaption: () => void;
  onCover: () => void;
  onDelete: () => void;
  onDrop: () => void;
  onOpen: () => void;
  onPick: () => void;
  onPointerDown: (event: PointerEvent) => void;
  /** A press while several are chosen. */
  onSelect: () => void;
  onStep: (key: string) => void;
  photo: SavedPhoto;
  /** Where it stands on the screen. */
  place: number;
  /** While several are chosen: whether this is one of them. */
  selected: boolean | undefined;
  /** Being dragged: here is only the gap it leaves. */
  taken: boolean;
};

export const photoName = ({ caption }: SavedPhoto, index: number, count: number) =>
  `${index === 0 ? "Cover photo" : `Photo ${index + 1} of ${count}`}${caption ? `, ${caption}` : ""}`;

/** One photo in the grid: a press opens it, its menu does everything else, and it can be dragged from anywhere. */
export function PhotoTile({ count, home, index, moving, onCaption, onCover, onDelete, onDrop, onOpen, onPick, onPointerDown, onSelect, onStep, photo, place, selected, taken }: Props) {
  const name = photoName(photo, index, count);
  const cover = place === 0;
  const choosing = selected !== undefined;
  const open = useRef<HTMLButtonElement>(null);
  // Its menu, where "Move" was chosen, is gone now. The arrow keys work from here.
  useEffect(() => { if (moving) open.current?.focus(); }, [moving]);
  return (
    <li
      className={styles.tile}
      data-cover={cover ? "" : undefined}
      data-id={photo.id}
      data-moving={moving ? "" : undefined}
      data-selected={selected ? "" : undefined}
      data-sort=""
      data-taken={taken ? "" : undefined}
      onPointerDown={choosing ? undefined : onPointerDown}
      style={{ order: place } satisfies CSSProperties}
    >
      <button
        aria-label={moving ? `${name}. Place ${place + 1} of ${count}` : name}
        aria-pressed={selected}
        className={styles.open}
        onClick={choosing ? onSelect : moving ? onDrop : onOpen}
        ref={open}
        type="button"
      >
        <HomePhotoView home={home} photo={photo} sizes={cover ? "(max-width: 560px) 100vw, 440px" : "(max-width: 560px) 50vw, 220px"} />
      </button>
      <span className={styles.labels}>
        {cover ? <span>Cover</span> : null}
        {isTiny(photo) ? <span>Very small</span> : null}
      </span>
      {photo.caption && !moving ? <span className={styles.caption}>{photo.caption}</span> : null}
      {choosing ? <span aria-hidden="true" className={styles.tick}>{selected ? <Icon name="check" size={18} /> : null}</span> : moving ? (
        <div className={styles.steps} data-fixed="">
          <button aria-disabled={place === 0} aria-label="Earlier" className="icon-button" onClick={() => onStep("ArrowLeft")} type="button"><Icon name="chevron-left" size={22} /></button>
          <button className="button sm" onClick={() => { open.current?.focus(); onDrop(); }} type="button">Done</button>
          <button aria-disabled={place === count - 1} aria-label="Later" className="icon-button" onClick={() => onStep("ArrowRight")} type="button"><Icon name="chevron-right" size={22} /></button>
        </div>
      ) : (
        <div data-fixed="">
          <Popover
            align="end"
            label={name}
            role="menu"
            rootClassName={styles.more}
            trigger={(props) => <button {...props} aria-label={`${name}: more`} className={styles.dots}><Icon name="more" size={20} /></button>}
          >
            {(close) => {
              const item = (icon: "grid" | "pencil" | "star" | "trash", label: string, run: () => void, bad = false) => (
                <button className="menu-item" data-tone={bad ? "bad" : undefined} onClick={() => { close(); run(); }} role="menuitem" type="button"><Icon name={icon} size={20} />{label}</button>
              );
              return (
                <>
                  {index ? item("star", "Make cover", onCover) : null}
                  {item("pencil", photo.caption ? "Edit caption" : "Add a caption", onCaption)}
                  {count > 1 ? item("grid", "Move", onPick) : null}
                  {item("trash", "Delete", onDelete, true)}
                </>
              );
            }}
          </Popover>
        </div>
      )}
    </li>
  );
}

/** A photo on its way, where it will stand. */
export function UploadTile({ place, queue, upload: { id, name, preview, state } }: { place: number; queue: ReturnType<typeof createPhotoQueue>; upload: PhotoUpload }) {
  const part = useSyncExternalStore(queue.subscribe, () => queue.part(id), () => 0);
  // All of it is there, and LiberDoor is storing it. That cannot be called back.
  const storing = state === "sending" && part >= 1;
  return (
    <li className={styles.tile} data-cover={place === 0 ? "" : undefined} data-id={id} data-uploading="" style={{ order: place }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small copy made in this browser */}
      {preview ? <img alt="" src={preview} /> : <Icon name="image" size={28} />}
      <div className={styles.progress}>
        <span>{state === "waiting" ? "Waiting" : storing ? "Almost done" : `${Math.floor(part * 100)}%`}</span>
        <progress aria-label={name} max={1} value={state === "waiting" ? 0 : storing ? undefined : part} />
      </div>
      <div className={styles.more}>
        <button aria-disabled={storing || undefined} aria-label={`Cancel ${name}`} className={styles.dots} onClick={storing ? undefined : () => queue.drop([id])} type="button"><Icon name="close" size={18} /></button>
      </div>
    </li>
  );
}

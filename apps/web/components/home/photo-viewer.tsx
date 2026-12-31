"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { HomeFacts, HomePhoto } from "../../lib/home-facts";
import { Icon } from "../icon";
import { useSoftLeave, useSwipedAway } from "../ui/leave";
import { useWayOut } from "../ui/way-out";
import { Enlargeable } from "./enlargeable";
import { HomePhotoView } from "./photo";
import type { usePhotoAddress } from "./photo-address";
import styles from "./photo-viewer.module.css";

export type PhotoHome = Pick<HomeFacts, "id" | "name" | "photos" | "type">;
type Address = ReturnType<typeof usePhotoAddress>;
type Props = { home: PhotoHome; onSeen: (index: number) => void; seen: number };

/** "Kitchen (photo 3 of 12)" */
export function photoLabel(caption: string | null, index: number, total: number) {
  return caption ? `${caption} (photo ${index + 1} of ${total})` : `Photo ${index + 1} of ${total}`;
}

/** The photos of a home over the whole screen: each one in full, or all of them to pick from. */
export function PhotoViewer({ address, ...props }: Props & { address: Address }) {
  const { home: { name, photos }, seen } = props;
  const { back, open, openAll, shown, turn } = address;
  const dialog = useRef<HTMLDialogElement>(null);
  const wayOut = useWayOut(dialog, back);
  const isAll = typeof shown !== "number";
  useSoftLeave(dialog, { unless: useSwipedAway() });

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useLayoutEffect(() => {
    const start = dialog.current?.querySelector<HTMLElement>("[data-focus]");
    start?.focus({ preventScroll: true });
    if (isAll) start?.scrollIntoView({ block: "center" });
  }, [isAll]);

  return (
    <dialog aria-label={`Photos of ${name}`} className={styles.viewer} data-dark="" ref={dialog} {...wayOut}>
      <div className={styles.head}>
        <span aria-live="polite">{isAll ? `${photos.length} photos` : `${seen + 1} of ${photos.length}`}</span>
        <div className={styles.tools}>
          {isAll || photos.length < 2 ? null : <button aria-label="All photos" className={styles.round} onClick={openAll} type="button"><Icon name="grid" size={22} /></button>}
          <button aria-label="Close" className={styles.round} onClick={back} type="button"><Icon name="close" size={24} /></button>
        </div>
      </div>
      {isAll ? <All {...props} onPick={open} /> : <One {...props} onSettled={turn} start={shown} />}
    </dialog>
  );
}

function All({ home, onPick, seen }: Props & { onPick: (index: number) => void }) {
  return (
    <ul className={styles.all}>
      {home.photos.map((photo, index) => (
        <li key={photo.id}>
          <button
            aria-label={photoLabel(photo.caption, index, home.photos.length)}
            data-focus={index === seen ? "" : undefined}
            onClick={() => onPick(index)}
            type="button"
          >
            <HomePhotoView home={home} photo={photo} sizes="(max-width: 767px) 50vw, 33vw" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Swipe, press an arrow, or use the keys for left, right, Home and End. */
function One({ home, onSeen, onSettled, seen, start }: Props & { onSettled: (index: number) => void; start: number }) {
  const { photos } = home;
  const strip = useRef<HTMLUListElement>(null);
  /** Where the strip is going: three quick presses go three photos on, however far it has come by then. */
  const goal = useRef(start);
  const isGoing = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = photos.length - 1;
  const within = (index: number) => Math.min(last, Math.max(0, index));

  // It starts at the photo that was asked for, and stays there when a phone is turned.
  useLayoutEffect(() => {
    const row = strip.current;
    if (!row) return;
    onSeen(goal.current);
    let width = 0;
    const watcher = new ResizeObserver(() => {
      if (row.clientWidth === width) return; // only its height: a swipe goes on
      width = row.clientWidth;
      row.scrollTo({ behavior: "instant", left: goal.current * width });
    });
    watcher.observe(row);
    return () => watcher.disconnect();
  }, [onSeen]);
  useEffect(() => () => clearTimeout(settling.current), []);

  function go(index: number) {
    const row = strip.current;
    if (!row) return;
    goal.current = within(index);
    isGoing.current = true;
    const isFar = Math.abs(goal.current - row.scrollLeft / row.clientWidth) > 3;
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({ behavior: isFar || isCalm ? "instant" : "smooth", left: goal.current * row.clientWidth });
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const to = { ArrowLeft: goal.current - 1, ArrowRight: goal.current + 1, End: last, Home: 0 }[event.key];
      if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      go(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <ul
        className={styles.strip}
        data-focus=""
        onScroll={({ currentTarget: row }) => {
          const at = within(Math.round(row.scrollLeft / row.clientWidth));
          if (at !== seen) onSeen(at);
          if (!isGoing.current) goal.current = at;
          clearTimeout(settling.current);
          settling.current = setTimeout(() => {
            isGoing.current = false;
            goal.current = at;
            onSettled(at);
          }, 150);
        }}
        ref={strip}
        tabIndex={-1}
      >
        {photos.map((photo, index) => (
          <li key={photo.id}>
            {/* Only the photos near the current one are loaded. */}
            {Math.abs(index - seen) <= 1 ? <Large home={home} index={index} isCurrent={index === seen} photo={photo} /> : null}
          </li>
        ))}
      </ul>
      {last ? (
        <>
          <button aria-disabled={seen === 0 || undefined} aria-label="Previous photo" className={`${styles.round} ${styles.previous}`} onClick={() => go(goal.current - 1)} type="button"><Icon name="chevron-left" size={28} /></button>
          <button aria-disabled={seen === last || undefined} aria-label="Next photo" className={`${styles.round} ${styles.next}`} onClick={() => go(goal.current + 1)} type="button"><Icon name="chevron-right" size={28} /></button>
        </>
      ) : null}
      {/* All of them in one place, so that a photo keeps its size whether its words take one line or two. */}
      <div className={styles.captions}>
        {photos.map(({ caption, id }, index) => (caption ? <p data-current={index === seen ? "" : undefined} key={id}>{caption}</p> : null))}
      </div>
    </>
  );
}

function Large({ home, index, isCurrent, photo }: { home: PhotoHome; index: number; isCurrent: boolean; photo: HomePhoto }) {
  const ratio = photo.width && photo.height ? photo.width / photo.height : null;
  return (
    <Enlargeable isCurrent={isCurrent} ratio={ratio}>
      {(isLarge) => (
        <HomePhotoView
          alt={photoLabel(photo.caption, index, home.photos.length)}
          className={styles.full}
          fit={ratio ? "cover" : "contain"}
          home={home}
          photo={photo}
          priority
          sizes={isLarge ? "300vw" : "100vw"}
        />
      )}
    </Enlargeable>
  );
}

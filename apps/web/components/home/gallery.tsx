"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../icon";
import styles from "./gallery.module.css";
import { HomePhotoView } from "./photo";
import { usePhotoAddress } from "./photo-address";
import { photoLabel, PhotoViewer, type PhotoHome } from "./photo-viewer";

/** So many stand on the page on a wide screen. A phone gets the others with the first swipe. */
const FIRST = 5;
/** How wide the photo stands on a wide screen. */
const wideAs = (index: number, total: number) => (total === 1 ? 1_240 : total === 2 ? 660 : total === 3 ? (index ? 420 : 830) : index ? 310 : 660);

/**
 * The photos at the top of a home: one large and up to four beside it, all of them behind a press. On a phone it is a
 * strip to swipe. Without photos it shows one labelled sample.
 */
export function Gallery({ home }: { home: PhotoHome }) {
  const { photos } = home;
  const total = photos.length;
  const address = usePhotoAddress(total);
  const { shown } = address;
  const strip = useRef<HTMLDivElement>(null);
  /** The photo somebody looked at last, here on a phone or in large. */
  const [seen, setSeen] = useState(typeof shown === "number" ? shown : 0);
  const [isSwiped, setSwiped] = useState(false);
  const isOpen = shown !== null;
  const latest = useRef(seen);
  useLayoutEffect(() => { latest.current = seen; }, [seen]);

  // The strip finds the photo somebody went on to in large, and keeps its own when a phone is turned.
  useLayoutEffect(() => {
    const row = strip.current;
    if (isOpen || !row) return;
    const show = () => row.scrollTo({ behavior: "instant", left: latest.current * row.clientWidth });
    show();
    const watcher = new ResizeObserver(show);
    watcher.observe(row);
    return () => watcher.disconnect();
  }, [isOpen]);

  if (!total) return <div className={styles.single}><HomePhotoView alt={home.name} home={home} photo={null} priority sizes="(max-width: 767px) 100vw, 900px" /></div>;
  const here = isSwiped || isOpen || seen >= FIRST ? photos : photos.slice(0, FIRST);

  return (
    <>
      <div className={styles.frame}>
        <div
          className={styles.grid}
          data-count={Math.min(total, FIRST)}
          onScroll={({ currentTarget: row }) => {
            // Under the large photos it does not lead, and where they stand side by side there is nothing to swipe.
            if (isOpen || row.scrollWidth <= row.clientWidth) return;
            setSwiped(true);
            setSeen(Math.min(total - 1, Math.max(0, Math.round(row.scrollLeft / row.clientWidth))));
          }}
          ref={strip}
        >
          {here.map((photo, index) => (
            <button
              aria-label={photoLabel(photo.caption, index, total)}
              className={styles.tile}
              key={photo.id}
              onClick={() => address.open(index)}
              tabIndex={index < FIRST ? undefined : -1}
              type="button"
            >
              <HomePhotoView home={home} photo={photo} priority={index === 0} sizes={`(max-width: 767px) 100vw, ${wideAs(index, total)}px`} />
            </button>
          ))}
        </div>
        {total > 1 ? (
          <button className={`button secondary sm ${styles.all}`} onClick={address.openAll} type="button">
            <Icon name="grid" size={18} />
            <span className={styles.wide}>See all {total} photos</span>
            <span className={styles.narrow}><span className="visually-hidden">All photos, </span>{seen + 1} of {total}</span>
          </button>
        ) : null}
      </div>
      {isOpen ? <PhotoViewer address={address} home={home} onSeen={setSeen} seen={seen} /> : null}
    </>
  );
}

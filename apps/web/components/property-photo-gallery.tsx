"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { photoLabel, stepPhotoIndex, swipeStep } from "../lib/photo-viewer";
import { Icon } from "./icon";
import { PrivatePropertyPhoto } from "./private-property-photo";
import { PropertyTypeArtwork } from "./property-type-artwork";
import "./property-photo-gallery.css";

type Photo = { id: string; alt?: string };

/**
 * Private property photos. "mosaic" is the listing-page header (cover plus up to four tiles);
 * "grid" shows every photo as a thumbnail. Any photo opens a full-screen viewer.
 */
export function PropertyPhotoGallery({ layout = "mosaic", photos, propertyType, seed, title }: {
  layout?: "mosaic" | "grid";
  photos: Photo[];
  propertyType: string;
  seed: string;
  title: string;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const count = photos.length;

  if (!count) {
    if (layout === "grid") return null;
    return (
      <div className="property-gallery mosaic is-empty">
        <PropertyTypeArtwork className="property-gallery-sample" priority seed={seed} sizes="(max-width: 899px) 100vw, 1184px" value={propertyType} />
        <span className="sample-photo-tag">Sample photo · the seller has not shared photos yet</span>
      </div>
    );
  }

  function open(index: number, event: MouseEvent<HTMLButtonElement>) {
    openerRef.current = event.currentTarget;
    setOpenIndex(index);
  }

  function close() {
    setOpenIndex(null);
    window.requestAnimationFrame(() => openerRef.current?.focus());
  }

  const tiles = layout === "mosaic" ? photos.slice(0, 5) : photos;
  return (
    <>
      <div className={`property-gallery ${layout}`} data-count={Math.min(count, 5)}>
        {tiles.map((photo, index) => (
          <button aria-label={`Open photo ${index + 1} of ${count}`} className="property-gallery-tile" key={photo.id} onClick={(event) => open(index, event)} type="button">
            <PrivatePropertyPhoto alt="" imageId={photo.id} key={photo.id} />
          </button>
        ))}
        {layout === "mosaic" && count > 1 ? (
          <>
            <button className="property-gallery-all" onClick={(event) => open(0, event)} type="button">
              <Icon name="grid" size={16} />See all {count} photos
            </button>
            <span aria-hidden="true" className="property-gallery-count">1 / {count}</span>
          </>
        ) : null}
      </div>
      {openIndex !== null ? (
        <PhotoViewer index={openIndex} onClose={close} onIndexChange={setOpenIndex} photos={photos} title={title} />
      ) : null}
    </>
  );
}

function PhotoViewer({ index, onClose, onIndexChange, photos, title }: {
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
  photos: Photo[];
  title: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const swipeStartRef = useRef<number | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const count = photos.length;
  const photo = photos[index] ?? photos[0]!;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index]);

  const step = (delta: number) => onIndexChange(stepPhotoIndex(index, count, delta));

  function swipeEnd(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (start === null) return;
    const direction = swipeStep(event.clientX - start);
    if (direction) step(direction);
  }

  return (
    <dialog
      aria-label={`Photos of ${title}`}
      className="photo-viewer"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (count < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
        event.preventDefault();
        step(event.key === "ArrowRight" ? 1 : -1);
      }}
      ref={dialogRef}
    >
      <div className="photo-viewer-bar">
        <p aria-live="polite" className="photo-viewer-count">{index + 1} of {count}</p>
        <p className="photo-viewer-title">{title}</p>
        <button aria-label="Close photos" className="photo-viewer-close" onClick={onClose} type="button">
          <Icon name="close" size={24} />
        </button>
      </div>
      <div
        className="photo-viewer-stage"
        onPointerCancel={() => { swipeStartRef.current = null; }}
        onPointerDown={(event) => { if (event.pointerType !== "mouse") swipeStartRef.current = event.clientX; }}
        onPointerUp={swipeEnd}
      >
        <PrivatePropertyPhoto alt={photoLabel(title, index, count, photo.alt)} className="photo-viewer-image" imageId={photo.id} key={photo.id} />
        {count > 1 ? (
          <>
            <button aria-label="Previous photo" className="photo-viewer-nav prev" onClick={() => step(-1)} type="button">
              <Icon name="chevron-left" size={28} />
            </button>
            <button aria-label="Next photo" className="photo-viewer-nav next" onClick={() => step(1)} type="button">
              <Icon name="chevron-right" size={28} />
            </button>
          </>
        ) : null}
      </div>
      {count > 1 ? (
        <div aria-label="All photos" className="photo-viewer-strip" ref={stripRef} role="group">
          {photos.map((item, itemIndex) => (
            <button
              aria-current={itemIndex === index}
              aria-label={`Show photo ${itemIndex + 1} of ${count}`}
              className="photo-viewer-thumb"
              key={item.id}
              onClick={() => onIndexChange(itemIndex)}
              type="button"
            >
              <PrivatePropertyPhoto alt="" imageId={item.id} key={item.id} />
            </button>
          ))}
        </div>
      ) : null}
    </dialog>
  );
}

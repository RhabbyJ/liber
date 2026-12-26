"use client";

import Image from "next/image";
import { useState } from "react";
import type { HomeType } from "@liber/validators";
import type { HomePhoto } from "../../lib/home-facts";
import { useOnline } from "../../lib/online";
import { propertyPhotoSrc } from "../../lib/property-photos";
import { Icon } from "../icon";
import styles from "./photo.module.css";

/** Whether a picture could not be loaded before React was there to hear of it. For its `ref`, beside `onError`. */
export const failedEarly = (image: HTMLImageElement | null) => Boolean(image?.complete && !image.naturalWidth);

/**
 * One photo of a home, filling its box, in the size the screen needs. Only people who may see the home can load it.
 * Without a photo it shows a sample of that kind of home and says so. Where that has no room, and once the home is out
 * of sight, it shows the outline of a house: a sample would be taken for the real one.
 */
export function HomePhotoView({ alt = "", className, fit = "cover", home, label = true, photo, priority = false, sizes }: {
  /** What it shows, "Kitchen". Empty when the address stands beside it. */
  alt?: string;
  className?: string;
  fit?: "contain" | "cover";
  /** Picks the sample: always the same one for the same home. */
  home: { id: string; isPast?: true; type: HomeType };
  /** False for a thumbnail, which has no room for "Sample photo". */
  label?: boolean;
  photo: HomePhoto | null | undefined;
  /** For the one large photo at the top of a page. */
  priority?: boolean;
  /** How wide it is on screen, as in <img sizes>. */
  sizes: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const isOnline = useOnline();
  const [wasOnline, setWasOnline] = useState(isOnline);
  if (isOnline !== wasOnline) {
    setWasOnline(isOnline);
    setFailed(null); // another try with the connection back
  }

  if (home.isPast || (!photo && !label)) {
    return (
      <span {...(alt ? { "aria-label": alt, role: "img" } : { "aria-hidden": true })} className={`${styles.box} ${styles.none} ${className ?? ""}`}>
        <Icon name="home" size={label ? 32 : 24} />
      </span>
    );
  }
  if (!photo) {
    return (
      <span className={`${styles.box} ${className ?? ""}`}>
        <Image alt={alt} fetchPriority={priority ? "high" : undefined} fill loading={priority ? "eager" : "lazy"} sizes={sizes} src={propertyPhotoSrc(home.type, home.id)} style={{ objectFit: "cover" }} />
        {label ? <span className={styles.sample}>Sample photo</span> : null}
      </span>
    );
  }
  const src = (width: number) => `/api/property-images/${encodeURIComponent(photo.id)}?w=${width}`;
  return (
    <span
      className={`${styles.box} ${className ?? ""}`}
      style={photo.placeholder && fit === "cover" ? { backgroundImage: `url("${photo.placeholder}")` } : undefined}
    >
      {failed === photo.id ? <span className={styles.failed}>{label ? "Photo unavailable" : <Icon name="home" size={24} />}</span> : (
        // eslint-disable-next-line @next/next/no-img-element -- the photo is private: next/image would keep a shared copy
        <img
          alt={alt}
          decoding="async"
          draggable={false}
          fetchPriority={priority ? "high" : undefined}
          height={photo.height ?? undefined}
          loading={priority ? "eager" : "lazy"}
          onError={() => setFailed(photo.id)}
          ref={(image) => { if (failedEarly(image)) setFailed(photo.id); }}
          sizes={sizes}
          src={src(photo.widths.at(-1) ?? 2048)}
          srcSet={photo.widths.length > 1 ? photo.widths.map((width) => `${src(width)} ${width}w`).join(", ") : undefined}
          style={{ objectFit: fit }}
          width={photo.width ?? undefined}
        />
      )}
    </span>
  );
}

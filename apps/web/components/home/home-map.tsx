"use client";

import { useState } from "react";
import type { HomeFacts } from "../../lib/home-facts";
import { mapHref, streetPicture } from "../../lib/home-map";
import { useOnline } from "../../lib/online";
import { Icon } from "../icon";
import { HomeMapSheet } from "./home-map-sheet";
import styles from "./home-map.module.css";
import { failedEarly } from "./photo";

/**
 * Where a home is: the streets around it, which open as a map to move, and one press to the person's own map app. Without
 * an exact position, or without the picture, only the link is there.
 */
export function HomeMap({ home }: { home: Pick<HomeFacts, "address" | "at" | "city" | "name" | "state" | "zip"> }) {
  const isOnline = useOnline();
  const [isOpen, setOpen] = useState(false);
  /** Whether there was a connection when the picture failed: once that changes it gets another try. */
  const [failed, setFailed] = useState<boolean | null>(null);
  const href = mapHref(home);
  if (!href) return null;
  const giveUp = () => setFailed(isOnline);
  const [wide, narrow] = home.at && failed !== isOnline
    ? [streetPicture(home.at, { height: 320, width: 800 }), streetPicture(home.at, { height: 280, width: 420 })] : [];
  return (
    <div className={styles.map}>
      {wide && narrow ? (
        <button aria-haspopup="dialog" className={styles.picture} onClick={() => setOpen(true)} type="button">
          <picture>
            <source media="(max-width: 639px)" srcSet={narrow} />
            <img alt={`Open the map of the streets around ${home.name}`} decoding="async" loading="lazy" onError={giveUp} ref={(image) => { if (failedEarly(image)) giveUp(); }} src={wide} />
          </picture>
        </button>
      ) : null}
      <a className={`link alone ${styles.link}`} href={href} rel="noreferrer" target="_blank">Open in Google Maps<Icon name="external" size={16} /></a>
      {home.at ? <HomeMapSheet at={home.at} href={href} name={home.name} onClose={() => setOpen(false)} open={isOpen} /> : null}
    </div>
  );
}

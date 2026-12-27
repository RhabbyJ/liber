"use client";

import { useState } from "react";
import { areaPicture } from "../../lib/area-picture";
import { useOnline } from "../../lib/online";
import { failedEarly } from "../home/photo";
import { Icon } from "../icon";
import styles from "./area-picture.module.css";

/** Where a buyer wants to live, seen from above, in the place where a home has its photo. The names stand below it. */
export function AreaPicture({ areas }: { areas: { slug: string }[] }) {
  const address = areaPicture(areas);
  const isOnline = useOnline();
  /** What failed, and whether there was a connection then: once that changes it gets another try. */
  const [failed, setFailed] = useState<string | null>(null);
  const attempt = `${isOnline} ${address}`;
  const giveUp = () => setFailed(attempt);
  return (
    <span className={styles.picture}>
      {address && failed !== attempt ? (
        // eslint-disable-next-line @next/next/no-img-element -- next/image would keep a copy, which Mapbox's terms do not allow
        <img alt="" decoding="async" loading="lazy" onError={giveUp} ref={(image) => { if (failedEarly(image)) giveUp(); }} src={address} />
      ) : <Icon name="map-pin" size={32} />}
    </span>
  );
}

/** Once under a list of such pictures, which have no room for it themselves: Mapbox's terms. */
export function PictureCredit() {
  return (
    <p className={`fine ${styles.credit}`}>
      Aerial pictures © <a href="https://www.mapbox.com/about/maps" rel="noreferrer" target="_blank">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">OpenStreetMap</a>
    </p>
  );
}

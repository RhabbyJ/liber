"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../icon";
import { drawn, loadMapbox, STREETS, type StreetMap } from "../map/mapbox";
import { Dialog, DialogFoot } from "../ui/dialog";
import { Alert } from "../ui/feedback";
import styles from "./home-map-sheet.module.css";

/** As close as the picture that was pressed. */
const ZOOM = 14.5;
type Place = { at: readonly [number, number]; name: string };

/** The streets around a home, to move and to zoom. Nothing of it is loaded before somebody opens it. */
export function HomeMapSheet({ href, onClose, open, ...place }: Place & { href: string; onClose: () => void; open: boolean }) {
  return (
    <Dialog onClose={onClose} open={open} title={place.name} wide>
      <Streets {...place} />
      <DialogFoot>
        <a className="button secondary" href={href} rel="noreferrer" target="_blank">Open in Google Maps<Icon name="external" size={16} /></a>
      </DialogFoot>
    </Dialog>
  );
}

function Streets({ at: [lng, lat], name }: Place) {
  const place = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<StreetMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(1);

  useEffect(() => {
    const off = new AbortController();
    let made: StreetMap | undefined;
    const end = () => { made?.remove(); made = undefined; };
    async function begin() {
      try {
        const library = await loadMapbox();
        if (off.signal.aborted) return;
        made = new library.Map({
          center: [lng, lat], container: place.current, dragRotate: false, maxZoom: 18, minZoom: 9, pitchWithRotate: false, projection: "mercator",
          style: STREETS, touchPitch: false, zoom: ZOOM,
        });
        new library.Marker({ color: getComputedStyle(place.current!).getPropertyValue("--green").trim() }).setLngLat([lng, lat]).addTo(made);
        await drawn(made, off.signal);
        if (!off.signal.aborted) setMap(made);
      } catch {
        end();
        if (!off.signal.aborted) setFailed(true);
      }
    }
    void begin();
    return () => { off.abort(); end(); setMap(null); };
  }, [lat, lng, round]);

  // The library itself leaves the movement out for people who don't want any.
  const zoomBy = (step: number) => map?.easeTo({ zoom: map.getZoom() + step });
  return (
    <div aria-busy={!map && !failed} aria-label={`Map of the streets around ${name}`} className={styles.place} role="region">
      <div className={styles.streets} ref={place} />
      {map ? (
        <div className={styles.zoom}>
          <button aria-label="Zoom in" onClick={() => zoomBy(1)} type="button"><Icon name="plus" size={20} /></button>
          <button aria-label="Zoom out" onClick={() => zoomBy(-1)} type="button"><Icon name="minus" size={20} /></button>
        </div>
      ) : failed ? (
        <div className={styles.trouble}>
          <Alert action={<button className="link" onClick={() => { setFailed(false); setRound(round + 1); }} type="button">Try again</button>} live>The street map could not load.</Alert>
        </div>
      ) : null}
    </div>
  );
}

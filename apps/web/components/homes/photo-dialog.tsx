"use client";

import { CAPTION_MAX, homeTextProblem } from "@liber/validators";
import { useEffect, useRef, useState } from "react";
import type { SavedPhoto } from "../../lib/direct-upload";
import type { HomeFacts } from "../../lib/home-facts";
import { isTiny } from "../../lib/property-photo-list";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { Field, Input } from "../ui/form";
import { photoName } from "./photo-tile";
import styles from "./photos.module.css";

/** One photo large, with its caption. What was typed is saved on the way to the next photo and when this closes. */
export function PhotoDialog({ atCaption, home, index, onCaption, onClose, onCover, onDelete, onIndex, photos }: {
  /** Opened to write the caption. */
  atCaption: boolean;
  home: Pick<HomeFacts, "id" | "type">;
  index: number;
  onCaption: (id: string, caption: string) => void;
  onClose: () => void;
  onCover: (photo: SavedPhoto) => void;
  onDelete: (photo: SavedPhoto) => void;
  onIndex: (index: number) => void;
  photos: SavedPhoto[];
}) {
  const photo = photos[index]!;
  const box = useRef<HTMLInputElement>(null);
  /** Null while nobody has typed: another device can have written a caption since this was opened. */
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");

  /** Saves the caption and goes on, or says what is wrong with it: nothing that was typed gets lost. */
  function leave(go?: () => void) {
    const wrong = homeTextProblem(typed ?? "", CAPTION_MAX);
    setProblem(wrong);
    if (wrong) { if (go) box.current?.focus(); return; }
    if (typed !== null) onCaption(photo.id, typed);
    setTyped(null);
    go?.();
  }
  const close = () => leave(onClose);
  const step = (to: number) => { if (to >= 0 && to < photos.length) leave(() => onIndex(to)); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft") step(index - 1);
      if (event.key === "ArrowRight") step(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Dialog onClose={close} open title={`Photo ${index + 1} of ${photos.length}`} wide>
      <DialogBody>
        <div className={styles.large}>
          <HomePhotoView alt={photoName(photo, index, photos.length)} fit="contain" home={home} key={photo.id} photo={photo} priority sizes="(max-width: 639px) 100vw, 712px" />
          {photos.length > 1 ? (
            <>
              <button aria-disabled={index === 0} aria-label="Previous photo" className={styles.previous} onClick={() => step(index - 1)} type="button"><Icon name="chevron-left" size={24} /></button>
              <button aria-disabled={index === photos.length - 1} aria-label="Next photo" className={styles.next} onClick={() => step(index + 1)} type="button"><Icon name="chevron-right" size={24} /></button>
            </>
          ) : null}
        </div>
        {isTiny(photo) ? <p className="meta">This photo is very small and will look blurred.</p> : null}
        <Field error={problem || undefined} label="Caption" name="caption" optional>
          <Input
            autoComplete="off"
            data-focus={atCaption ? "" : undefined}
            defaultValue={photo.caption ?? ""}
            key={photo.id}
            onBlur={() => leave()}
            onChange={(event) => { setTyped(event.target.value); setProblem(""); }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault(); // or the same press opens the photo again, which gets the focus back
              close();
            }}
            placeholder="Kitchen, new in 2024"
            ref={box}
          />
        </Field>
      </DialogBody>
      <DialogFoot>
        <button className="button danger-quiet" onClick={() => onDelete(photo)} type="button">Delete</button>
        {/* The same button before and after, so the keyboard keeps its place and a reader says what has become of the photo. */}
        {photos.length > 1 ? <button aria-disabled={index === 0} className="button secondary" onClick={() => { if (index) leave(() => onCover(photo)); }} type="button">{index ? "Make cover" : "Cover photo"}</button> : null}
        <button className="button" onClick={close} type="button">Done</button>
      </DialogFoot>
    </Dialog>
  );
}

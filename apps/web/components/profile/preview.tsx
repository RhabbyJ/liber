"use client";

import { useEffect, useRef, useState } from "react";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { PictureCredit } from "../buyer/area-picture";
import { BuyerView } from "../buyer/buyer-view";
import { BuyerCard } from "../search/buyer-card";
import { Dialog, DialogBody } from "../ui/dialog";
import { Segments } from "../ui/form";
import styles from "./preview.module.css";

/** Before somebody publishes, and wherever they look at their own card. */
const WHO_SEES_IT = "Everybody sees your first name and last initial, your wishes, your badges and a rounded budget. Only approved sellers see the rest and can invite you. Your full name, email and documents stay private.";

/** The card in the list, as a picture: nothing in it can be pressed. */
export function CardPreview({ buyer }: { buyer: BuyerFacts }) {
  return (
    <>
      <div inert>
        <BuyerCard card={{ ...buyer, invited: [], isNew: false, match: null, note: null, saved: false, viewedAt: null }} href="/" />
      </div>
      {buyer.wishes.areas.length ? <PictureCredit /> : null}
    </>
  );
}

const VIEWS = [{ label: "On the map", value: "card" }, { label: "Your page", value: "page" }];

/** What sellers see: the card or the whole page. `words`: the buyer is writing about themselves, and only the page shows that, at its end. */
function Views({ buyer, words = false }: { buyer: BuyerFacts; words?: boolean }) {
  const [view, setView] = useState(words ? "page" : "card");
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = pageRef.current;
    if (!words || !box) return;
    // Beside the questions this box scrolls. In a dialog the dialog does.
    if (box.closest("dialog")) box.scrollIntoView({ block: "end" });
    else box.scrollTo(0, box.scrollHeight);
  }, [buyer.bio, view, words]);
  return (
    <div className="stack">
      <Segments block label="What sellers see" onValue={setView} options={VIEWS} value={view} />
      {view === "card" ? <CardPreview buyer={buyer} /> : <div className={styles.page} ref={pageRef}><BuyerView buyer={buyer} /></div>}
    </div>
  );
}

/** Beside the questions on a wide screen. */
export function Preview({ buyer, words }: { buyer: BuyerFacts; words: boolean }) {
  return (
    <section aria-label="What sellers see" className={styles.beside}>
      <p className={styles.title}>What sellers see</p>
      <Views buyer={buyer} key={words ? "words" : "facts"} words={words} />
      <p className="meta">{WHO_SEES_IT}</p>
    </section>
  );
}

/** The same where there is no room beside the questions: the words, unless it is `brief`, and the rest behind a link. */
export function PreviewLink({ brief, buyer, className, words }: { brief: boolean; buyer: BuyerFacts; className: string; words: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <p className="soft">{brief ? null : `${WHO_SEES_IT} `}<button aria-haspopup="dialog" className="link alone" onClick={() => setOpen(true)} type="button">See what sellers see</button></p>
      <Dialog onClose={() => setOpen(false)} open={open} title="What sellers see" wide>
        <DialogBody><Views buyer={buyer} words={words && buyer.bio !== null} /></DialogBody>
      </Dialog>
    </div>
  );
}

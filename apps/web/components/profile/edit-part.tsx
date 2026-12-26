"use client";

import { asksAbout } from "@liber/validators";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { formOfPart, losesAnswers, textOfPart, type BuyerAnswers, type ChosenArea, type ProfilePart } from "../../lib/buyer-profile";
import { useUnsaved } from "../homes/unsaved";
import { call } from "../ui/call";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { LeaveButton } from "../ui/form";
import { useSending } from "../ui/sending";
import { toast } from "../ui/toast";
import type { Change } from "./autosave";
import { AboutField, DetailFields, FeatureFields, HomeFields, MoneyFields, PlaceFields } from "./fields";
import { sayRefusal, Trouble, unanswered, type Refusal } from "./trouble";
import { SAVE_PART } from "./use-autosave";
import { useProblems } from "./use-problems";
import styles from "./my-profile.module.css";

const TITLES: Record<ProfilePart, string> = { about: "Your plans", areas: "Your places", features: "Features", home: "The home", money: "Money" };

type Props = { answers: BuyerAnswers; part: ProfilePart; places: ChosenArea[] };

/** Opens just the fields of one part. `label` for a place where "Edit" says too little. */
export function EditPart({ className = `button ghost sm ${styles.edit}`, label, ...props }: Props & { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button aria-haspopup="dialog" aria-label={label ? undefined : `Edit ${TITLES[props.part].toLowerCase()}`} className={className} onClick={() => setOpen(true)} type="button">{label ?? "Edit"}</button>
      {open ? <EditDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function EditDialog({ answers, onClose, part, places }: Props & { onClose: () => void }) {
  /** As the page had it when the dialog was opened. Behind it the page can be read again meanwhile. */
  const [saved] = useState(answers);
  const [draft, setDraft] = useState(saved);
  const latest = useRef(saved);
  /** An answer got lost, so the server may have something else by now. */
  const isUnsure = useRef(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [sending, send] = useSending();
  const { boxRef, formRef, isRight, look, problems } = useProblems(part, draft, () => latest.current);
  const { keep } = useUnsaved();
  const held = sending ? "saving" : textOfPart(part, draft) === textOfPart(part, saved) ? null : "typed";
  useEffect(() => {
    keep("edit", held);
    return () => keep("edit", null);
  }, [held, keep]);
  /** Where somebody was when they were asked whether to discard. */
  const from = useRef<Element | null>(null);

  // In a text that is there already, people go on at its end.
  useEffect(() => {
    const box = document.activeElement;
    if (box instanceof HTMLTextAreaElement) box.setSelectionRange(box.value.length, box.value.length);
  }, []);

  function change(next: Change) {
    if (sending) return; // the dialog closes with the answer, and this would be gone
    setRefusal(null);
    latest.current = { ...latest.current, ...(typeof next === "function" ? next(latest.current) : next) };
    setDraft(latest.current);
  }

  /** Escape and a press outside are easily done by accident. */
  function leave() {
    if (textOfPart(part, latest.current) === textOfPart(part, saved)) { onClose(); return; }
    if (!leaving) from.current = document.activeElement;
    setLeaving(true);
  }

  function stay() {
    setLeaving(false);
    if (from.current instanceof HTMLElement) from.current.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (sending) return;
    setLeaving(false);
    if (!(await isRight())) return;
    send(async (isHere) => {
      const result = await call(SAVE_PART[part], formOfPart(part, latest.current, isUnsure.current ? undefined : textOfPart(part, saved)));
      if (result.ok) {
        // It is saved, and the dialog closes with the new page. Whoever leaves before that loses nothing and is not asked.
        keep("edit", "busy");
        toast(result.message!);
        return onClose;
      }
      if (result.code === "UNANSWERED" && !result.offline) isUnsure.current = true;
      if (isHere()) setRefusal(unanswered(result));
      // The browser's Back has led somewhere else, and there it would look as if it had worked.
      else sayRefusal(result, "Your change wasn't saved.");
    });
  }

  const fields = { answers: draft, onChange: change, problems };
  return (
    <Dialog locked={sending} onClose={leave} open title={TITLES[part]} wide={part === "home" || part === "features"}>
      <form className={styles.form} noValidate onBlur={look} onSubmit={submit} ref={formRef}>
        <DialogBody>
          {part === "areas" ? <PlaceFields {...fields} box={boxRef} places={places} /> : null}
          {part === "home" ? <><HomeFields {...fields} /><DetailFields {...fields} /></> : null}
          {/* The features stand in another part of the page, where nobody looks now. */}
          {part === "home" && !asksAbout(draft.homeTypes).rooms && losesAnswers(saved, draft.homeTypes) ? <p role="status">Land has no rooms or features. Yours are removed when you save.</p> : null}
          {part === "features" ? <><p className={`soft ${styles.pretty}`}>Press once if it&apos;s nice to have, twice if it&apos;s a must.</p><FeatureFields {...fields} /></> : null}
          {part === "money" ? <MoneyFields {...fields} /> : null}
          {part === "about" ? <AboutField {...fields} hideLabel /> : null}
        </DialogBody>
        <DialogFoot>
          {/* The keys keep the buttons apart. Without them "Keep editing" turns into "Save" while it is pressed, and sends the form.
              `autoFocus` works for it, and `data-focus` would not: the dialog is open by now. */}
          {leaving ? (
            <Fragment key="leaving">
              <strong className={styles.leaving} role="alert">Discard your changes?</strong>
              <button className="button danger-quiet" onClick={onClose} type="button">Discard</button>
              <button autoFocus className="button" onClick={stay} type="button">Keep editing</button>
            </Fragment>
          ) : (
            <Fragment key="editing">
              {refusal ? <Trouble refusal={refusal} /> : null}
              <LeaveButton busy={sending} onClick={onClose} />
              <button className="button" data-busy={sending ? "" : undefined} type="submit">Save</button>
            </Fragment>
          )}
        </DialogFoot>
      </form>
    </Dialog>
  );
}

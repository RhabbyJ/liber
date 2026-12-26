"use client";

import { TOUR_DAYS_AHEAD, TOUR_LENGTHS, TOUR_NOTE_MAX, TOUR_TIMES_MAX, type TourMinutes } from "@liber/validators";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { dateTime, dayKey, weekday } from "../../lib/format";
import { firstName } from "../../lib/person";
import { clashAt, fromPacificClock, inTime, ownClock, pacificClock, shortClock, TOUR_HOURS, tourDays, tourWhen, type Busy } from "../../lib/tour-times";
import { Icon } from "../icon";
import { useDraft } from "../invites/draft";
import { useRefocus } from "../saved/use-refocus";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { Alert, Skeleton } from "../ui/feedback";
import { Chips, Field, LeaveButton, Refusal, Segments, Textarea } from "../ui/form";
import { useSending } from "../ui/sending";
import { useNow } from "../ui/time";
import { toast, toastRefusal } from "../ui/toast";
import type { Chat } from "./chat";
import { nextTour, openProposal, whyClosed } from "./next-step";
import { OwnTime } from "./own-time";
import { problemOf, request, type Problem } from "./request";
import { proposeTour } from "./sync";
import styles from "./tour-dialog.module.css";
import { useZone } from "./use-clock";

/**
 * `actionId` makes sending the same times twice harmless. Times are what a clock in Los Angeles shows. What the person has
 * not touched is null, and comes from the times that are there already.
 */
type Draft = { actionId: string; day: string; minutes: TourMinutes | null; note: string; times: string[] | null };
const NOTHING: Draft = { actionId: "", day: "", minutes: null, note: "", times: null };

type Props = {
  /** Where the chat is known already, the dialog is complete from the start. Without it, it asks. */
  chat?: Chat;
  conversationId: string;
  onClose: () => void;
  onSent?: () => void;
  open: boolean;
  /** Why nobody can answer any more, when the page around it knows. What was chosen stays, and only "Send" goes. */
  over?: string;
  /** A buyer who has answered the invite already, on the page of the invite. */
  replied?: boolean;
};

/** Proposes up to three tour times. Works in an open chat, and for a buyer on an invite they have not answered (it accepts the invite). */
export function TourDialog({ open, ...props }: Props) {
  const { chat, conversationId } = props;
  // Leaving the dialog, or the page, loses nothing. Both people of a chat can use the same computer.
  const kept = useDraft<Draft>(`tour:${conversationId}:${chat?.role ?? "BUYER"}`, NOTHING);
  return open ? <OpenTourDialog {...props} kept={kept} /> : null;
}

type OpenProps = Omit<Props, "open"> & { kept: ReturnType<typeof useDraft<Draft>> };

/** Gone when it is closed, so whoever has left before the answer came hears in a message why it did not work. */
function OpenTourDialog(props: OpenProps) {
  const sending = useSending();
  return (
    <Dialog locked={sending[0]} onClose={props.onClose} open title="Choose tour times" wide>
      <TourForm {...props} sending={sending} />
    </Dialog>
  );
}

function TourForm({ chat: given, conversationId, kept: { draft, forget, write }, onClose, onSent, over: said, replied, sending: [busy, startSending] }: OpenProps & {
  sending: ReturnType<typeof useSending>;
}) {
  const now = useNow();
  const zone = useZone();
  const formRef = useRef<HTMLFormElement>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const about = useAbout(conversationId);
  const chat = given ?? about?.chat;
  const name = chat ? firstName(chat.person) : "";
  const over = said ?? (chat && whyClosed(chat, now));
  const proposed = chat && openProposal(chat.tours, now);
  const mine = proposed?.by === "me" ? proposed.slots.map(({ at }) => pacificClock(at)) : [];
  const agreed = chat && nextTour(chat.tours, now)?.startsAt;

  const days = tourDays(now, TOUR_DAYS_AHEAD).filter((day) => clocksOf(day, now).length > 0);
  // Whoever changes something or answers with other times most likely means the same days.
  const before = (proposed ? proposed.slots.map(({ at }) => at) : agreed ? [agreed] : []).map(dayKey);
  const day = days.includes(draft.day) ? draft.day : days.find((one) => before.includes(one)) ?? days[0]!;
  const minutes = draft.minutes ?? proposed?.minutes ?? (chat && nextTour(chat.tours, now)?.minutes) ?? 30;
  const isAgreed = (shown: string) => Boolean(agreed) && shown === pacificClock(agreed!);
  const times = (draft.times ?? mine).filter((shown) => inTime(fromPacificClock(shown)!, now) && !isAgreed(shown));
  const isFull = times.length >= TOUR_TIMES_MAX;

  function change(next: Partial<Draft>) {
    setProblem(null);
    // Something else is being proposed now, so it is not a repetition of what was sent before.
    write({ ...draft, ...next, actionId: crypto.randomUUID() });
  }

  function refuse(message: string, at: string) {
    setProblem({ code: "", message });
    formRef.current?.querySelector<HTMLElement>(at)?.focus();
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (busy || over) return;
    if (!times.length) return refuse("Choose at least one time.", "[data-times] input:not(:disabled)");
    if (mine.length && !draft.note.trim() && minutes === proposed?.minutes && String(times) === String(mine)) {
      return refuse(`${name} has these times already.`, "[data-times] input:not(:disabled)");
    }
    if ([...draft.note.trim()].length > TOUR_NOTE_MAX) return refuse("The note is too long.", "textarea");
    const actionId = draft.actionId || crypto.randomUUID();
    write({ ...draft, actionId });
    startSending(async (isHere) => {
      const refused = await proposeTour(conversationId, { clientActionId: actionId, minutes, note: draft.note, times }).then(() => null, problemOf);
      if (refused) {
        if (isHere()) setProblem(refused);
        else toastRefusal(refused);
        return;
      }
      forget();
      // In the chat itself the times are there already.
      if (!given) toast(name ? `Times sent to ${name}` : "Times sent");
      return () => {
        write(NOTHING);
        onClose();
        onSent?.();
      };
    });
  }

  return (
    <form noValidate onSubmit={send} ref={formRef}>
      <DialogBody>
        {chat ? <p className="soft">{hint(chat, { agreed: agreed ? tourWhen(agreed, now, zone) : "", replaced: proposed?.by, replied })}</p>
          : about === undefined ? <Skeleton height={24} width="70%" /> : null}
        <Days days={days} legend={ownClock(now, zone) ? "Day (Pacific Time)" : "Day"} now={now} onDay={(next) => write({ ...draft, day: next })} picked={times} value={day} />
        <div className={styles.choose}>
          <div className={styles.hours} data-times="">
            {TOUR_HOURS.map(({ clocks, label }) => {
              const open = clocksOf(day, now, clocks).map((shown) => `${day}T${shown}`);
              if (!open.length) return null;
              const chosen = times.filter((shown) => open.includes(shown));
              return (
                <section aria-label={`${label}, ${weekday(noon(day))}`} className={styles.part} key={label}>
                  <h3>{label}</h3>
                  <Chips
                    name="time"
                    onValue={(next) => change({ times: [...times.filter((shown) => !chosen.includes(shown)), ...next].sort() })}
                    options={open.map((shown) => {
                      const at = fromPacificClock(shown)!;
                      const note = isAgreed(shown) ? "Agreed" : clashAt(at, minutes, about?.busy ?? []) ? "Busy" : "";
                      return { disabled: isAgreed(shown) || (isFull && !chosen.includes(shown)), label: <>{shortClock(at)}{note ? <small>{note}</small> : null}</>, value: shown };
                    })}
                    value={chosen}
                  />
                </section>
              );
            })}
          </div>
          <div className={styles.rest}>
            <Picked busy={about?.busy ?? []} minutes={minutes} onRemove={(gone) => change({ times: times.filter((shown) => shown !== gone) })} times={times} />
            <Field group label="How long" name="minutes">
              <Segments
                block
                onValue={(next) => change({ minutes: Number(next) as TourMinutes })}
                options={TOUR_LENGTHS.map(({ label, value }) => ({ label, value: String(value) }))}
                value={String(minutes)}
              />
            </Field>
            <Field hint="Sent as a message after your times." label="Note" name="note" optional>
              <Textarea max={TOUR_NOTE_MAX} onChange={(event) => change({ note: event.currentTarget.value })} rows={3} value={draft.note} />
            </Field>
          </div>
        </div>
      </DialogBody>
      <DialogFoot>
        {/* Above the button that was pressed, because the top of a sheet can be out of sight. */}
        {over ? <div className={styles.said}><Alert live>{over}</Alert></div> : problem ? <div className={styles.said}><Refusal refusal={{ ...problem, ok: false }} /></div> : null}
        <LeaveButton busy={busy} onClick={onClose}>{over ? "Close" : "Cancel"}</LeaveButton>
        {over ? null : (
          <button aria-disabled={busy || undefined} className="button" data-busy={busy ? "" : undefined} type="submit">
            {times.length > 1 ? `Send ${times.length} times` : "Send time"}
          </button>
        )}
      </DialogFoot>
    </form>
  );
}

/** Whom it is about, and the person's other tours. Null when that could not be read: it only adds hints. */
function useAbout(conversationId: string) {
  const [about, setAbout] = useState<{ busy: Busy[]; chat: Chat } | null>();
  useEffect(() => {
    const leaving = new AbortController();
    request<{ busy: Busy[]; chat: Chat }>(`/api/conversations/${conversationId}/tours`, { signal: leaving.signal })
      .then(setAbout, () => { if (!leaving.signal.aborted) setAbout(null); });
    return () => leaving.abort();
  }, [conversationId]);
  return about;
}

/** Who gets the times, and what sending them does to what is already there. */
function hint({ home, person, role, state }: Chat, { agreed, replaced, replied }: { agreed: string; replaced?: "me" | "them"; replied?: boolean }) {
  const name = firstName(person);
  return [
    `Suggest up to three times. ${name} picks the one that suits best.`,
    role === "BUYER" && state.kind === "waiting" && !replied ? `Sending times also accepts the invite to ${home.name}.` : "",
    agreed ? `Your tour ${agreed} stays until ${name} accepts a new time.` : "",
    replaced === "them" ? `This replaces the times ${name} suggested.` : replaced ? `${name} sees only the new times.` : "",
  ].filter(Boolean).join(" ");
}

function Picked({ busy, minutes, onRemove, times }: { busy: Busy[]; minutes: number; onRemove: (time: string) => void; times: string[] }) {
  const id = useId();
  const { list } = useRefocus<HTMLElement>(times);
  return (
    <section {...list} aria-labelledby={id} className={styles.picked}>
      <h3 id={id}>Your times</h3>
      {times.map((shown) => {
        const at = fromPacificClock(shown)!;
        const clash = clashAt(at, minutes, busy);
        return (
          <div className={styles.pick} data-id={shown} key={shown}>
            <span>
              <strong>{dateTime(at)}</strong>
              <OwnTime at={at} />
              {clash ? <small data-tone="wait">Overlaps with your {clash.name}</small> : null}
            </span>
            <button aria-label={`Remove ${dateTime(at)}`} className="icon-button" onClick={() => onRemove(shown)} type="button"><Icon name="close" size={18} /></button>
          </div>
        );
      })}
      <p className="soft">{times.length >= TOUR_TIMES_MAX ? "Three is the most. Remove one to choose another." : times.length ? "You can add another one." : "None yet."}</p>
    </section>
  );
}

function Days({ days, legend, now, onDay, picked, value }: { days: string[]; legend: string; now: Date; onDay: (day: string) => void; picked: string[]; value: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const today = dayKey(now);
  const turn = (direction: 1 | -1) => strip.current?.scrollBy({ left: direction * (strip.current.clientWidth - 120) });

  // A day that is chosen already is in view when the dialog opens.
  useEffect(() => { strip.current?.querySelector(":checked")?.parentElement?.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" }); }, []);

  return (
    <fieldset className={styles.days}>
      <legend>{legend}</legend>
      {/* For a mouse. A finger swipes, and the keyboard walks through the days themselves. */}
      <div aria-hidden="true" className={styles.turn}>
        <button className="icon-button" onClick={() => turn(-1)} tabIndex={-1} type="button"><Icon name="chevron-left" size={20} /></button>
        <button className="icon-button" onClick={() => turn(1)} tabIndex={-1} type="button"><Icon name="chevron-right" size={20} /></button>
      </div>
      <div className={`side-scroll ${styles.strip}`} ref={strip}>
        {days.map((day) => {
          const [name, month, number] = weekday(noon(day)).split(/,?\s/);
          const count = picked.filter((shown) => shown.startsWith(day)).length;
          return (
            <label className={styles.day} key={day}>
              <input checked={day === value} data-focus={day === value ? "" : undefined} name="day" onChange={() => onDay(day)} type="radio" value={day} />
              <span>{day === today ? "Today" : name}</span>
              <strong>{number}</strong>
              <span>{month}</span>
              {count ? <span className={`count ${styles.chosen}`}><span className="visually-hidden">, chosen: </span>{count}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A moment that is in this day everywhere in Los Angeles' year. */
const noon = (day: string) => fromPacificClock(`${day}T12:00`)!;

const HOURS = TOUR_HOURS.flatMap(({ clocks }) => clocks);
function clocksOf(day: string, now: Date, clocks = HOURS) {
  return clocks.filter((shown) => { const at = fromPacificClock(`${day}T${shown}`); return at && inTime(at, now); });
}

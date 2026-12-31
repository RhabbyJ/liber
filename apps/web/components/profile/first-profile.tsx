"use client";

import { asksAbout } from "@liber/validators";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { allProblems, asSellersSee, PART_FIELDS, isAnswered, isNeeded, lackedIn, openStep, partOfStep, STEPS, stepsFor, unfinishedStep, type BuyerAnswers, type ChosenArea, type Step } from "../../lib/buyer-profile";
import { useOnline } from "../../lib/online";
import { publish } from "../../server/buyer/actions";
import type { CheckAhead } from "../../server/identity/check";
import { Icon } from "../icon";
import { call } from "../ui/call";
import { useSending } from "../ui/sending";
import { toast } from "../ui/toast";
import type { Change, SaveState } from "./autosave";
import { AboutField, DetailFields, FeatureFields, HomeFields, MoneyFields, PlaceFields } from "./fields";
import styles from "./first-profile.module.css";
import { Preview, PreviewLink } from "./preview";
import { ProfileSkeleton } from "./profile-skeleton";
import { sayRefusal, Trouble, unanswered, type Refusal } from "./trouble";
import { useAutosave } from "./use-autosave";
import { useProblems } from "./use-problems";

type Props = {
  answers: BuyerAnswers;
  /** What stands between these answers and the map. */
  idCheck: CheckAhead;
  me: BuyerFacts;
  places: ChosenArea[];
  /** Filled in from what they looked for as a guest. */
  taken?: Partial<BuyerAnswers>;
};

/** Answers that are online now. The browser's Back still finds the page with their questions, and that has to be asked for again. */
const published = new WeakSet<BuyerAnswers>();

export function FirstProfile(props: Props) {
  const router = useRouter();
  const [done] = useState(() => published.has(props.answers));
  useEffect(() => { if (done) router.refresh(); }, [done, router]);
  return done ? <ProfileSkeleton /> : <Questions {...props} />;
}

/**
 * The first profile: one question on each screen, the three that are needed first. From the last of them on it can be
 * published, or made better. Every answer is saved while it is given, so somebody can stop at any point and go on
 * tomorrow or on another device. The step is in the address, so the browser's Back works too.
 */
function Questions({ answers: initial, idCheck, me, places, taken }: Props) {
  const router = useRouter();
  const { change: keep, latest, save, saveMissing, trouble, ...saved } = useAutosave(initial, me.person.code, taken);
  const { answers } = saved;
  // Not behind what was filled in for them: they have not seen it yet.
  const [first] = useState(() => openStep(taken ? initial : answers));
  const steps = stepsFor(answers);
  const step = stepFrom(useSearchParams().get("step"), first, steps, unfinishedStep(answers));
  const next = steps[steps.indexOf(step) + 1];
  const { boxRef, formRef, isRight, look, problems } = useProblems(partOfStep(step), answers, latest);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const isOnline = useOnline();
  const [publishing, send] = useSending();
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** The questions that stand in the browser's history, in order. The browser cannot tell what is behind the page. */
  const visited = useRef([step]);
  const [shown, setShown] = useState({ back: false, step });
  if (shown.step !== step) setShown({ back: STEPS.indexOf(step) < STEPS.indexOf(shown.step), step });

  // A new question starts at the top, for the eyes and for the keyboard.
  const before = useRef(step);
  useEffect(() => {
    if (before.current === step) return;
    before.current = step;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  function change(next: Change) {
    setRefusal(null);
    keep(next);
  }

  function show(to: Step) {
    visited.current = [...visited.current.slice(0, Math.max(0, visited.current.indexOf(step))), step, to];
    window.history.pushState(null, "", `?step=${to}`);
  }

  /** To the next question. */
  async function goOn(event: FormEvent) {
    event.preventDefault();
    if (publishing || !next || !(await isRight())) return;
    void save();
    show(next);
  }

  function goBack() {
    void save();
    const [here, to] = [visited.current.indexOf(step), steps[steps.indexOf(step) - 1]!];
    if (here > 0 && visited.current[here - 1] === to) { window.history.back(); return; }
    // Somebody who came back later starts in the middle: nothing of this stands behind the page, so it must not be left.
    visited.current = [to];
    window.history.replaceState(null, "", `?step=${to}`);
  }

  async function finish(isHere: () => boolean) {
    setRefusal(null);
    if (!(await isRight())) return;
    // A question that was left with something wrong in it, by the browser's Back.
    const open = unfinishedStep(latest());
    if (open) { show(open); return; }
    let unsaved = await save(true);
    let result = unsaved ?? await call(publish);
    // Another window took away what this page still shows.
    const lacked = result.ok ? [] : lackedIn(result.errors);
    if (!unsaved && lacked.length && !Object.keys(allProblems(latest())).length) {
      unsaved = await saveMissing(lacked);
      result = unsaved ?? await call(publish);
    }
    if (!result.ok) {
      if (!isHere()) sayRefusal(result, "Your profile isn't published yet.");
      // What cannot be saved is said by itself, for as long as it is so.
      else if (result !== unsaved || result.offline) setRefusal(unanswered(result));
      return;
    }
    published.add(initial);
    const { message, next } = result;
    if (next && isHere()) return () => router.push(next);
    // Whoever has gone elsewhere in the meantime stays there, and hears it there.
    toast(message!);
    router.refresh();
  }

  /** Whoever presses Enter in a box for a price does not want to go on yet. It puts away the keyboard of a phone. */
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || step !== "money" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (event.target.type === "text") event.target.blur();
  }

  const buyer = asSellersSee(answers, me);
  const fields = { answers, onChange: change, problems };
  const { rooms } = asksAbout(answers.homeTypes);
  const QUESTIONS: Record<Step, { body: ReactNode; text: string; title: string }> = {
    about: { body: <AboutField {...fields} />, text: "A few sentences help sellers see why their home fits.", title: "Tell sellers about your plans" },
    areas: { body: <PlaceFields {...fields} box={boxRef} places={places} />, text: "Up to five places in Los Angeles County, the main one first. Sellers see you on the map in all of them.", title: "Where do you want to live?" },
    details: { body: <DetailFields {...fields} />, text: "Skip what doesn't matter. The fewer limits you set, the more homes fit.", title: rooms ? "Any limits on size or year?" : "How much land?" },
    features: { body: <FeatureFields {...fields} />, text: "Press once if it's nice to have, twice if it's a must.", title: "What matters to you?" },
    home: { body: <HomeFields {...fields} />, text: "Choose every type you would buy.", title: "What kind of home?" },
    money: { body: <MoneyFields {...fields} />, text: "It tells sellers whether their home fits.", title: "What's your budget?" },
  };
  const { body, text, title } = QUESTIONS[step];

  // The needed questions and the others count on their own: whoever has answered the first three has done it.
  const needed = isNeeded(step);
  const group = steps.filter((one) => isNeeded(one) === needed);
  const at = group.indexOf(step);
  const canPublish = step === "money" || !needed;
  const goesOn = !canPublish || (step !== "money" && next);
  const said = refusal?.offline && isOnline ? null : refusal;

  return (
    // Without "off" some browsers fill in what stood here when somebody left the page. The server can know better by now.
    <form autoComplete="off" className={`page ${styles.flow}`} data-immersive method="dialog" noValidate onKeyDown={onKeyDown} onSubmit={goOn} ref={formRef}>
      <div className={styles.questions}>
        <div className={styles.top}>
          <div aria-hidden="true" className="steps">{group.map((one, index) => <span data-done={index <= at ? "" : undefined} key={one} />)}</div>
          <div className={styles.line}>
            <span className="meta">{needed ? `Step ${at + 1} of ${group.length}` : `Optional · ${at + 1} of ${group.length}`}</span>
            <SaveLine state={saved.state} />
          </div>
        </div>

        <div className={styles.step} data-back={shown.back ? "" : undefined} key={step} onBlur={look}>
          <div>
            <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
            <p className="soft">{text}</p>
            {taken && isNeeded(step) && PART_FIELDS[partOfStep(step)].some((field) => field in taken) ? <p className="meta">Taken from your search. Change anything.</p> : null}
          </div>
          {body}
          {/* Said before they begin, and again where they publish. */}
          {idCheck && (step === steps[0] || canPublish) ? <p className="meta">To publish, you verify your ID{idCheck.price ? ` for ${idCheck.price}` : ""}. That way every buyer here is a real person.</p> : null}
          {goesOn ? null : <PreviewLink buyer={buyer} className={styles.phone!} words={step === "about"} />}
        </div>

        <div className={`action-bar ${styles.bar}`}>
          {said ? <Trouble refusal={said} /> : trouble ? <Trouble onRetry={() => void save(true)} refusal={trouble} /> : null}
          {/* Every question has its own buttons, so that a double click answers only one (lib/second-click.ts). */}
          <Fragment key={step}>
            {step === steps[0] ? null : <button className="button secondary" onClick={goBack} type="button">Back</button>}
            {step === "money" ? <button className="button secondary" type="submit">Add more</button> : null}
            {canPublish ? <button className={goesOn ? "button secondary" : "button"} data-busy={publishing ? "" : undefined} onClick={() => { if (!publishing) send(finish); }} type="button">Publish</button> : null}
            {goesOn ? <button className="button" type="submit">{isAnswered(step, answers) ? "Continue" : "Skip"}</button> : null}
          </Fragment>
        </div>
      </div>
      <aside className={styles.aside}><Preview buyer={buyer} words={step === "about"} /></aside>
    </form>
  );
}

/** The step to show: the one in the address when it can be reached, or where the person was. */
function stepFrom(wanted: string | null, first: Step, steps: Step[], unfinished: Step | null): Step {
  const furthest = unfinished ? steps.indexOf(unfinished) : steps.length - 1;
  const at = steps.indexOf((wanted ?? first) as Step);
  // Somebody who changed to land comes back to a question that is no longer asked.
  const known = at < 0 ? steps.indexOf(first) : at;
  return steps[Math.max(0, Math.min(known, furthest))]!;
}

/** Whether the answers have arrived. Quiet as long as they do. */
function SaveLine({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  if (state === "failed") return <span className={styles.failed}>Not saved</span>;
  if (state === "waiting") return <span className="meta">Not saved yet</span>;
  return <span className={`meta ${styles.saved}`}>{state === "saved" ? <><Icon name="check" size={16} />Saved</> : "Saving"}</span>;
}

"use client";

import type { LoiKey } from "@liber/validators/src/loi-terms";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useUnsaved } from "../homes/unsaved";
import { Icon } from "../icon";
import { Question, StepsCard, stepsForm, useQuestion } from "../ui/steps";
import { backTo, CHECK, pushAddress, replaceAddress, useAddress } from "./address";
import { EditLine } from "./edit-line";
import { toFirstError } from "./edit-parts";
import { Editor, whyNoSums } from "./editor";
import editStyles from "./edit.module.css";
import styles from "./first-letter.module.css";
import { leaveAt, leftAt, STEPS } from "./first-steps";
import railStyles from "./letter-rail.module.css";
import { askAgain } from "./lines";
import { MoneyPanel } from "./money-panel";
import { PreApproval, ProofOfFunds } from "./pre-approval";
import { problemsOf } from "./proposal";
import { SaveLine } from "./save-line";
import { SumButton } from "./sum-button";
import { sumsNow } from "./sums";
import type { Draft } from "./use-draft";
import type { WriterProps } from "./writer";

const never = () => () => {};
const ORDER = [...STEPS.map(({ key }) => key), CHECK];

/**
 * The buyer's first letter: a few questions, then the whole letter to look over. It is saved while they answer, so they
 * can stop at any point. The step is in the address, so the browser's Back works too.
 */
export function FirstLetter({ draft, ...letter }: WriterProps & { draft: Draft }) {
  const { about, aboutHome, conversationId, homeId, letterId, own, writing: { evidence, funds, version } } = letter;
  const { other } = about;
  const { change, saving, terms } = draft;
  const { leave } = useUnsaved();
  const problems = problemsOf(null, terms, "BUYER");
  // Somebody who comes back goes on where they left, and on another device where something is missing.
  const [start] = useState(() => (version ? STEPS.find(({ lines }) => lines.some((key) => problems[key]))?.key ?? CHECK : STEPS[0]!.key));
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const [left, setLeft] = useState<string | null>();
  if (inBrowser && left === undefined) setLeft(version ? leftAt(letterId) : null);
  const wanted = useAddress().get("step");
  const step = [wanted, left].find((name) => name === CHECK || STEPS.some(({ key }) => key === name)) ?? start;
  const at = STEPS.findIndex(({ key }) => key === step);
  const [began] = useState(terms);
  const [asked, setAsked] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const question = useQuestion(ORDER, step);
  // Not before it is known where they left.
  useEffect(() => { if (inBrowser) leaveAt(letterId, step); }, [inBrowser, letterId, step]);

  if (step === CHECK) return <Editor {...letter} draft={draft} title="Check your LOI" />;

  const { lines } = STEPS[at]!;
  const missing = lines.filter((key) => problems[key]);
  const errors = asked === step ? problems : {};
  const go = (to: string) => {
    const turn = () => pushAddress(`?step=${to}`, step);
    // A file that is on its way goes on from question to question, but not to the letter behind the last one.
    if (to === CHECK) leave(turn);
    else turn();
  };
  const next = STEPS[at + 1]?.key ?? CHECK;

  function goOn(event: FormEvent) {
    event.preventDefault();
    if (askAgain(formRef.current)) return;
    void draft.save();
    if (!missing.length) { go(next); return; }
    flushSync(() => setAsked(step));
    toFirstError(formRef.current);
  }

  function goBack() {
    if (askAgain(formRef.current, { once: true })) return;
    const to = STEPS[at - 1]!.key;
    // Somebody who came back later starts in the middle: nothing of this stands behind the page, so it must not be left.
    if (!backTo(to)) replaceAddress(`?step=${to}`);
  }

  const edit = { about, base: null, onTerms: change, opened: began, terms };
  const line = (key: LoiKey) => <EditLine {...edit} errors={errors[key]} field={key} key={key} />;
  const paidWithLoan = terms.financing.type === "LOAN";
  const sums = sumsNow("BUYER", terms, other, own);
  const access = { homeId, letterId, own, price: terms.price, role: "BUYER" } as const;
  const QUESTIONS: Record<string, { body: ReactNode; text: string; title: string }> = {
    buyer: {
      body: <>{line("buyerName")}{line("buyerContact")}{line("agent")}{terms.agent ? line("agentFee") : null}</>,
      text: `${other} sees this when you submit the LOI. Until then nobody does.`, title: "Who is buying?",
    },
    payment: {
      body: <>{line("financing")}{terms.financing.type === "CASH" ? null : line("down")}{paidWithLoan ? <><h2 className={styles.sub}>Your lender</h2>{line("lender")}</> : null}</>,
      text: `You can change this until ${other} answers.`, title: "How will you pay?",
    },
    price: { body: <>{aboutHome}<div className={editStyles.edit}>{line("price")}</div>{line("city")}</>, text: `A letter of intent (LOI) tells ${other} your terms. It is not an offer or a contract.`, title: "What price do you propose?" },
    time: {
      body: <>{line("closingDays")}{line("inspectionDays")}{paidWithLoan ? line("appraisalDays") : null}{terms.financing.type === "CASH" ? null : line("loanDays")}</>,
      text: "Contingencies give you time to check, and to step back.", title: "How much time do you need?",
    },
  };
  const { body, text, title } = QUESTIONS[step]!;

  return (
    <>
      <div className="detail-bar">
        <Link className="back-link" href={`/messages/${conversationId}`}><Icon name="chevron-left" size={20} />Chat with {other}</Link>
        <SaveLine saving={saving} />
      </div>
      <form className={`${stepsForm} ${styles.form}`} data-immersive method="dialog" noValidate onSubmit={goOn} ref={formRef}>
        <StepsCard
          aside={
            <section aria-label="Your costs" className={`card ${styles.costs}`}>
              {sums ? <MoneyPanel access={access} sums={sums} /> : <p className="soft">{whyNoSums(terms)}</p>}
            </section>
          }
          buttons={
            <>
              {sums?.total ? <p className={railStyles.now}><SumButton access={access} sums={{ ...sums, total: sums.total }} /></p> : null}
              {at > 0 ? <button className="button secondary" onClick={goBack} type="button">Back</button> : null}
              {asked === step && missing.length && step !== "price" ? <button className="button ghost" onClick={() => { if (!askAgain(formRef.current, { once: true })) go(next); }} type="button">Skip for now</button> : null}
              <button className="button" type="submit">Continue</button>
            </>
          }
          done={at + 1}
          of={STEPS.length}
          where={<span className="meta">Step {at + 1} of {STEPS.length}</span>}
        >
          <div>
            <Question key={step} question={question} text={text} title={title}>{body}</Question>
            {paidWithLoan && evidence ? <div className={styles.paper} hidden={step !== "payment"}><PreApproval evidence={evidence} /></div> : null}
            {terms.financing.type === "CASH" && funds ? <div className={styles.paper} hidden={step !== "payment"}><ProofOfFunds funds={funds} other={other} price={terms.price && terms.price / 100} /></div> : null}
          </div>
        </StepsCard>
      </form>
    </>
  );
}

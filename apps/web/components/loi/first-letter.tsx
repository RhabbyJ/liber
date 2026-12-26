"use client";

import type { LoiKey } from "@liber/validators/src/loi-terms";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useUnsaved } from "../homes/unsaved";
import { Icon } from "../icon";
import { backTo, CHECK, pushAddress, replaceAddress, useAddress } from "./address";
import { EditLine } from "./edit-line";
import { toFirstError } from "./edit-parts";
import { Editor, whyNoSums } from "./editor";
import editStyles from "./edit.module.css";
import styles from "./first-letter.module.css";
import { STEPS } from "./first-steps";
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
  // Somebody who comes back goes on where something is missing.
  const [start] = useState(() => (version ? STEPS.find(({ lines }) => lines.some((key) => problems[key]))?.key ?? CHECK : STEPS[0]!.key));
  const wanted = useAddress().get("step");
  const step = wanted === CHECK || STEPS.some(({ key }) => key === wanted) ? wanted! : start;
  const at = STEPS.findIndex(({ key }) => key === step);
  const [began] = useState(terms);
  const [asked, setAsked] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new question starts at the top, for the eyes and for the keyboard.
  const before = useRef(step);
  useEffect(() => {
    if (before.current === step) return;
    before.current = step;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  if (step === CHECK) return <Editor {...letter} draft={draft} title="Check your letter" />;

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
      text: `${other} sees this when you submit the letter. Until then nobody does.`, title: "Who is buying?",
    },
    payment: {
      body: <>{line("financing")}{terms.financing.type === "CASH" ? null : line("down")}{paidWithLoan ? <><h2 className={styles.sub}>Your lender</h2>{line("lender")}</> : null}</>,
      text: `You can change this until ${other} answers.`, title: "How will you pay?",
    },
    price: { body: <>{aboutHome}<div className={editStyles.edit}>{line("price")}</div>{line("city")}</>, text: `A letter of intent tells ${other} your terms. It is not an offer or a contract.`, title: "What price do you propose?" },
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
      <form className={styles.flow} data-immersive method="dialog" noValidate onSubmit={goOn} ref={formRef}>
        <div className={styles.questions}>
          <div className={styles.top}>
            <div aria-hidden="true" className="steps">{STEPS.map(({ key }, index) => <span data-done={index <= at ? "" : undefined} key={key} />)}</div>
            <span className="meta">Step {at + 1} of {STEPS.length}</span>
          </div>
          <div>
            <div className={styles.step} key={step}>
              <div>
                <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
                <p className="soft">{text}</p>
              </div>
              {body}
            </div>
            {paidWithLoan && evidence ? <div className={styles.paper} hidden={step !== "payment"}><PreApproval evidence={evidence} /></div> : null}
            {terms.financing.type === "CASH" && funds ? <div className={styles.paper} hidden={step !== "payment"}><ProofOfFunds funds={funds} other={other} price={terms.price && terms.price / 100} /></div> : null}
          </div>
          <div className={`action-bar ${styles.bar}`}>
            {sums?.total ? <p className={railStyles.now}><SumButton access={access} sums={{ ...sums, total: sums.total }} /></p> : null}
            {at > 0 ? <button className="button secondary" onClick={goBack} type="button">Back</button> : null}
            {asked === step && missing.length && step !== "price" ? <button className="button ghost" onClick={() => { if (!askAgain(formRef.current, { once: true })) go(next); }} type="button">Skip for now</button> : null}
            <button className="button" type="submit">Continue</button>
          </div>
        </div>
        <aside className={styles.aside}>
          <section aria-label="Your costs" className="card">
            {sums ? <MoneyPanel access={access} sums={sums} /> : <p className="soft">{whyNoSums(terms)}</p>}
          </section>
        </aside>
      </form>
    </>
  );
}

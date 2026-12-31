"use client";

import type { LoiKey, LoiTerms } from "@liber/validators/src/loi-terms";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { countOf, exactMoney, listOf } from "../../lib/format";
import { discardLoi } from "../../server/loi/actions";
import { useUnsaved } from "../homes/unsaved";
import { Icon } from "../icon";
import { call } from "../ui/call";
import { ConfirmButton } from "../ui/confirm-button";
import { Alert } from "../ui/feedback";
import { toast } from "../ui/toast";
import { leaveAddress } from "./address";
import { Earlier } from "./earlier";
import { forgetLeft } from "./first-steps";
import { PriceEditor } from "./edit-money";
import { toFirstError } from "./edit-parts";
import editStyles from "./edit.module.css";
import { LOI_KEYS, mayChange, nameOf } from "./fields";
import { LetterPart } from "./letter-parts";
import railStyles from "./letter-rail.module.css";
import styles from "./letter.module.css";
import { askAgain, Lines, type Opened } from "./lines";
import { MoneyPanel } from "./money-panel";
import { MissingPreApproval, useToPreApproval } from "./pre-approval";
import { changesOf, partsToWrite, problemsOf, proposalOf } from "./proposal";
import { Review } from "./review";
import { SaveLine } from "./save-line";
import { SumButton } from "./sum-button";
import { differenceOf, sumsNow } from "./sums";
import type { Draft } from "./use-draft";
import type { WriterProps } from "./writer";

/** What is missing for a sum. */
export const whyNoSums = ({ price }: LoiTerms) => `Enter ${price ? "your down payment" : "a price"} to see what it comes to.`;

/**
 * The letter as somebody is changing it. It looks like the letter one reads, only that its lines can be opened. What is
 * different from the version before is marked while it is written, and what it does to their money stands beside it.
 */
export function Editor({ draft, title, ...letter }: WriterProps & { draft: Draft; title: string }) {
  const { about, aboutHome, conversationId, counter, homeId, letterId, own, sequence, state, writing: { base, carried, earlier, evidence, tour } } = letter;
  const { other, role, version } = about;
  const { terms } = draft;
  const router = useRouter();
  const { leave } = useUnsaved();
  const toPreApproval = useToPreApproval();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [pricing, setPricing] = useState(false);
  const [seen, setSeen] = useState<LoiKey[]>([]);
  // Whoever arrives at the end of a first letter wants to know at once what is missing.
  const [asked, setAsked] = useState(!base);
  const [reviewing, setReviewing] = useState(false);

  // What was pressed to come here is gone, and the keyboard would start again above the page.
  useEffect(() => { if (document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true }); }, []);

  const next = proposalOf(base, terms, role);
  const problems = problemsOf(base, next, role);
  // A price that is still being typed is less than any down payment.
  const errors = Object.fromEntries(Object.entries(problems).filter(([key]) => (asked || seen.includes(key as LoiKey)) && !(pricing && key === "down")));
  const changes = base ? changesOf(base, next) : [];
  const sums = sumsNow(role, next, other, own);
  const difference = differenceOf(base && sumsNow(role, base, other, own), sums);
  const compared = difference && `${difference} than ${version}`;
  const paper = role === "BUYER" && next.financing.type === "LOAN" ? evidence : null;
  const submit = counter ? "Submit counter" : "Submit LOI";

  function open(line: Opened | null) {
    if (opened) setSeen((lines) => [...lines, opened.key]);
    setOpened(line);
  }

  function review() {
    if (askAgain(rootRef.current)) return;
    const wrong = LOI_KEYS.find((key) => problems[key]);
    if (wrong) {
      flushSync(() => { setAsked(true); open(wrong === "price" ? null : opened?.key === wrong ? opened : { key: wrong, terms }); });
      toFirstError(wrong === "price" ? rootRef.current : document.getElementById(`line-${wrong}`));
      return;
    }
    open(null);
    if (paper?.ready === false) toPreApproval();
    else if (!changes.length && (state === "mine" || state === "theirs")) {
      toast(state === "mine" ? `Nothing is different yet. Change a line, or go back and agree to ${version}.` : "Nothing is different yet. Change the line you want to correct.");
    } else setReviewing(true);
  }

  async function discard(_: unknown, form: FormData) {
    const result = await draft.discard(() => call(discardLoi, form));
    // Without changes this button is gone and the form with it, so nobody would hear of its success.
    if (result.ok && base) leaveAddress();
    if (result.ok && !base) forgetLeft();
    return result;
  }

  const access = { homeId, letterId, own, price: next.price, role };
  const parts = partsToWrite(base, next, role).map((part) => ({ ...part, more: part.more.filter((key) => key !== "price"), rows: part.rows.filter(({ key }) => key !== "price") }));
  const lines = { about, base, errors, onOpen: open, onTerms: draft.change, opened, terms };
  const reviewButton = <button className="button block" onClick={review} type="button">{!base ? "Continue" : counter ? "Review counter" : "Review LOI"}</button>;

  return (
    <>
      <div className="detail-bar">
        {base
          ? <button className="back-link" onClick={() => { if (!askAgain(rootRef.current, { once: true })) leave(() => leaveAddress()); }} type="button"><Icon name="chevron-left" size={20} />Back to the LOI</button>
          : <Link className="back-link" href={`/messages/${conversationId}`}><Icon name="chevron-left" size={20} />Chat with {other}</Link>}
        <SaveLine saving={draft.saving} />
      </div>
      <div className={styles.desk} data-immersive ref={rootRef}>
        <header className={`section ${styles.head}`}>
          <p className={styles.paper}>
            <strong>Draft of a {counter ? "counter" : "letter of intent"}{next.price ? `, ${exactMoney(next.price / 100)}` : ""}</strong><br />
            Not submitted. This is not an offer, a contract or a signature.
          </p>
          <div className={`${styles.title} ${styles.screen}`}>
            <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
            <p className="soft">Only you see this until you submit it.{base ? "" : " Who pays what is the usual split in Los Angeles County."}{role === "SELLER" ? ` ${mayChange("financing", role, next) ? "Who" : `How ${other} pays and who`} buys is up to ${other}.` : ""}</p>
          </div>
          {aboutHome}
          {draft.moved || (carried && state === "mine") ? <Alert live>{other} sent a new version since you began. Your changes now stand on it.</Alert> : null}
          {/* A line that is open closes, unless there is something in it that nobody can read. */}
          <div
            className={`${editStyles.edit} ${styles.screen}`} onBlur={() => setPricing(false)}
            onFocus={() => { setPricing(true); if (opened && !document.querySelector(`#line-${opened.key} [data-unread]`)) open(null); }}
          >
            <PriceEditor about={about} base={base} errors={errors.price} onTerms={draft.change} opened={terms} terms={terms} />
          </div>
          {earlier ? <div className={styles.screen}><Earlier base={base} draft={draft} letterId={letterId} role={role} /></div> : null}
        </header>
        <div className={styles.body}>
          {parts.map(({ key, more, rows, title: name }) => (rows.length || more.length ? (
            <LetterPart className={rows.length ? "" : styles.screen} key={key} title={name}>
              <Lines {...lines} more={more} rows={rows} />
              {key === "money" && paper ? <MissingPreApproval className={editStyles.paper} evidence={paper} /> : null}
            </LetterPart>
          ) : null))}
        </div>
        <div className={styles.rail}>
          <section aria-label="Your costs" className="card">
            {sums ? <MoneyPanel access={access} compared={compared} sums={sums} /> : <p className="soft">{whyNoSums(next)}</p>}
            {base ? (
              <>
                <hr className="divider" />
                <p>{changes.length ? <><strong>{countOf(changes.length, "change")}</strong>: {listOf(changes.map(nameOf))}</> : <span className="soft">No changes yet</span>}</p>
              </>
            ) : null}
            <div className={railStyles.main}>{reviewButton}</div>
            {/* An agent or a partner may want to read it first. Only the letter goes on paper, and it says that it is a draft. */}
            {base ? null : <button className="button ghost block" onClick={() => { flushSync(() => open(null)); window.print(); }} type="button">Print or save a copy</button>}
            {base && !changes.length ? null : (
              <ConfirmButton
                action={discard} cancel="Keep it" className="button ghost block" confirm="Discard" fields={{ letterId }} label={base ? "Discard changes" : "Discard this LOI"}
                onSuccess={base ? undefined : () => router.push(`/messages/${conversationId}`)} title={base ? "Discard your changes?" : "Discard this LOI?"}
              >
                <p>{base ? `Your LOI goes back to ${version}.` : `Everything you wrote is deleted. ${other} never saw it.`}</p>
              </ConfirmButton>
            )}
          </section>
        </div>
      </div>
      <div className={`action-bar ${railStyles.bar}`}>
        {sums?.total ? (
          <p className={railStyles.now}>
            {base
              ? <><SumButton access={access} compared={compared} label={role === "BUYER" ? undefined : "Your cash"} sums={{ ...sums, total: sums.total }} />{changes.length ? <span className="soft">{countOf(changes.length, "change")}</span> : null}</>
              : <SumButton access={access} sums={{ ...sums, total: sums.total }} />}
          </p>
        ) : null}
        {reviewButton}
      </div>
      {reviewing && sums ? (
        <Review
          base={base} compared={compared} correcting={state === "theirs"} draft={draft} letterId={letterId} onClose={() => setReviewing(false)} other={other} role={role}
          sequence={sequence} submit={submit} sums={sums} terms={next} tour={tour}
        />
      ) : null}
    </>
  );
}

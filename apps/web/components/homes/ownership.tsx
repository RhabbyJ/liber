"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { TEST_HOME } from "../../lib/home-text";
import { endTestHome } from "../../server/admin/actions";
import { removePaper, reusePhotoId, sendForReview, testOwnHome } from "../../server/homes/actions";
import type { HomePage } from "../../server/homes/page";
import { Icon } from "../icon";
import { ConfirmButton } from "../ui/confirm-button";
import { Alert } from "../ui/feedback";
import { ActionForm, Field, Refusal, SubmitButton } from "../ui/form";
import { DocumentUpload } from "../upload/document-upload";
import styles from "./ownership.module.css";
import part from "./part.module.css";
import type { HomeTarget } from "./part";

type Props = Pick<HomePage, "ownership" | "status" | "testing"> & { hasAddress: boolean; target: HomeTarget };

/** Who owns this home: two papers and the seller's word, then somebody at LiberDoor looks at them. */
export function Ownership(props: Props) {
  return (
    <section aria-labelledby="ownership-title" className={`section ${part.part}`} id="ownership">
      <h2 id="ownership-title" tabIndex={-1}>Ownership</h2>
      {props.hasAddress ? <Proof {...props} /> : <p className="soft">Add the address first. It has to be on the bill.</p>}
    </section>
  );
}

/** The button is gone then. What stands under the heading now is the answer, so it comes into view. */
const toHeading = () => document.getElementById("ownership-title")?.focus();
/** "Remove" goes together with its paper. The keyboard goes on with the button beside it, which stays. */
const toNext = () => (document.activeElement?.closest("form")?.nextElementSibling as HTMLElement | null | undefined)?.focus({ preventScroll: true });

function Proof({ ownership: { knownId, open, papers, review, toSend }, status, target, testing }: Props) {
  const [owns, setOwns] = useState(false);
  /** A file on its way, or pages that were not uploaded yet. */
  const [isIdBusy, setIdBusy] = useState(false);
  const [isBillBusy, setBillBusy] = useState(false);
  if (review === "APPROVED") {
    const sent = [{ label: "Photo ID", paper: papers.photoId }, { label: "Bill or tax statement", paper: papers.address }].flatMap(({ label, paper }) => (paper ? [{ ...paper, label }] : []));
    return (
      <>
        <p><span className="mark"><Icon name="verified" size={18} />Ownership verified</span></p>
        {sent.length ? (
          <ul className={styles.papers}>
            {sent.map(({ id, label, name }) => (
              <li key={id}>
                <Icon name="doc" size={20} />
                <p><strong>{label}</strong> <span className="soft">{name}</span></p>
                <a className="link" href={`/api/documents/${id}`} rel="noreferrer" target="_blank">View<span className="visually-hidden"> {name}</span></a>
              </li>
            ))}
          </ul>
        ) : null}
      </>
    );
  }
  const isTest = status.kind === "READY";
  const complete = !toSend.photoId && !toSend.address;
  const send: typeof sendForReview = async (previous, form) => {
    const busy = isIdBusy && isBillBusy ? "both papers" : isIdBusy ? "your photo ID" : isBillBusy ? "your bill or tax statement" : "";
    return busy ? { code: "UPLOADING", message: `Finish uploading ${busy} first.`, ok: false } : sendForReview(previous, form);
  };
  /** Takes back what nobody has asked the team to look at yet. */
  const remove = (paper: typeof papers.photoId): ReactNode => (review === "PENDING" || !paper?.removable ? null : (
    <ActionForm action={removePaper} fields={{ ...target, documentId: paper.id }} onSuccess={toNext}><SubmitButton className="button ghost sm">Remove</SubmitButton></ActionForm>
  ));
  return (
    <>
      {review === "PENDING" ? <Alert title="We're checking your papers." tone="wait">You&apos;ll get a notification when it&apos;s done.</Alert>
        : status.kind === "REJECTED" ? <Alert title="Not verified yet." tone="bad">{status.reason}</Alert>
          : <p className="soft">Two papers show that this home is yours to sell. Only our team sees them.</p>}
      {open ? (
        <div className={styles.uploads}>
          <DocumentUpload
            current={toSend.photoId ? null : papers.photoId}
            hint="The owner's driver's license or passport, as a PDF or photo"
            label="Photo ID"
            onBusy={setIdBusy}
            purpose={{ ...target, evidence: "GOVERNMENT_ID", kind: "OWNERSHIP" }}
            remove={remove(papers.photoId)}
          />
          {knownId && toSend.photoId && !isIdBusy ? (
            <ActionForm action={reusePhotoId} fields={target} onSuccess={toHeading}>
              <SubmitButton className="button ghost sm">Use the ID you sent for {knownId}</SubmitButton>
            </ActionForm>
          ) : null}
          <DocumentUpload
            current={toSend.address ? null : papers.address}
            hint="A recent utility, tax or mortgage bill with the owner's name and this address"
            label="Bill or tax statement"
            name="Bill"
            onBusy={setBillBusy}
            purpose={{ ...target, evidence: "PROPERTY_ADDRESS_PROOF", kind: "OWNERSHIP" }}
            remove={remove(papers.address)}
          />
        </div>
      ) : <Alert tone="wait">Papers can&apos;t be uploaded at the moment. Please come back later.</Alert>}
      {review === "PENDING" ? null : (
        <ActionForm action={send} className={styles.send} fields={target} onSuccess={toHeading} refused={(refusal) => <Missing complete={complete} refusal={refusal} what={`${toSend.photoId} ${toSend.address}`} />}>
          <Field group hideLabel hint="Claiming a home that isn't yours to sell may be illegal." label="Your word" name="statement">
            <div><label className="check"><input checked={owns} name="statement" onChange={(event) => setOwns(event.target.checked)} type="checkbox" value="yes" />I own this home, or I may sell it for its owner.</label></div>
          </Field>
          <SubmitButton className={complete && !isTest ? "button" : "button secondary"}>Send for review</SubmitButton>
        </ActionForm>
      )}
      {testing ? (
        <div className={styles.test}>
          <p className="meta">{isTest ? "You opened this home for testing." : "Testing: open this home for invites without papers."}</p>
          {isTest ? (
            <ConfirmButton action={endTestHome} className="button secondary sm" confirm="End the test" danger={false} fields={{ propertyId: target.homeId }} label="End the test" title="End the test?">
              <p>Its invites and chats go on hold until the home is really verified.</p>
            </ConfirmButton>
          ) : <TestApproval target={target} />}
        </div>
      ) : null}
    </>
  );
}

/**
 * Until a paper arrives: then it is no longer true. The form itself stays, because its button may be pressed in that moment.
 * Whoever pressed it too early, while a file was on its way, hears that it can go out now: nothing was sent.
 */
function Missing({ complete, refusal, what }: ComponentProps<typeof Refusal> & { complete: boolean; what: string }) {
  const [said, setSaid] = useState({ isOver: false, refusal, what });
  if (said.refusal !== refusal || said.what !== what) setSaid({ isOver: said.refusal === refusal, refusal, what });
  if (!said.isOver) return <Refusal refusal={refusal} />;
  return complete && refusal.code === "UPLOADING" ? <Alert live tone="wait">Both papers are uploaded. Now send them for review.</Alert> : null;
}

/** While only the team uses LiberDoor. Everywhere the home then says that nobody checked it. */
export function TestApproval({ className = "button secondary sm", icon = false, target }: { className?: string; icon?: boolean; target: HomeTarget }) {
  return (
    <ConfirmButton action={testOwnHome} className={className} confirm="Test approval" danger={false} fields={target} label={icon ? <><Icon name="wrench" size={20} />Test approval</> : "Test approval"} title="Open this home for testing?">
      <p>You say that you own this home, or may sell it for its owner. Nobody checks it, and buyers see “{TEST_HOME}”.</p>
    </ConfirmButton>
  );
}

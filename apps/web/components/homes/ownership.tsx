"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { TEST_HOME } from "../../lib/home-text";
import { endTestHome } from "../../server/admin/actions";
import { removePaper, reusePhotoId, sendForReview, testOwnHome, verifyOwnHome } from "../../server/homes/actions";
import type { HomePage } from "../../server/homes/page";
import { Icon } from "../icon";
import { ConfirmButton } from "../ui/confirm-button";
import { Alert } from "../ui/feedback";
import { ActionForm, Field, Refusal, SubmitButton } from "../ui/form";
import { DocumentUpload } from "../upload/document-upload";
import styles from "./ownership.module.css";
import part from "./part.module.css";
import type { HomeTarget } from "./part";

type Props = Pick<HomePage, "ownership" | "price" | "status" | "testing"> & { hasAddress: boolean; target: HomeTarget };

/** Who owns this home. A checked ID that names the owner on record is enough; otherwise somebody at LiberDoor looks at a paper. */
export function Ownership(props: Props) {
  return (
    <section aria-labelledby="ownership-title" className={`section ${part.part}`} id="ownership">
      <h2 id="ownership-title" tabIndex={-1}>Ownership</h2>
      {props.hasAddress ? <Proof {...props} /> : <p className="soft">Add the address first. It has to be on the paper.</p>}
    </section>
  );
}

/** The button is gone then. What stands under the heading now is the answer, so it comes into view. */
const toHeading = () => document.getElementById("ownership-title")?.focus();
/** "Remove" goes together with its paper. The keyboard goes on with the button beside it, which stays. */
const toNext = () => (document.activeElement?.closest("form")?.nextElementSibling as HTMLElement | null | undefined)?.focus({ preventScroll: true });

function Proof(props: Props) {
  const { ownership: { knownId, papers, review, toSend, way }, status, target, testing } = props;
  const [owns, setOwns] = useState(false);
  /** A file on its way, or pages that were not uploaded yet. */
  const [isIdBusy, setIdBusy] = useState(false);
  const [isBillBusy, setBillBusy] = useState(false);
  if (review === "APPROVED") {
    const sent = [{ label: "Photo ID", paper: papers.photoId }, { label: "Tax bill or deed", paper: papers.address }].flatMap(({ label, paper }) => (paper ? [{ ...paper, label }] : []));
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
  /** Stripe has checked it, so nobody asks for a photo of it. */
  const isIdChecked = !toSend.photoId && !papers.photoId;
  const complete = !toSend.photoId && !toSend.address;
  const send: typeof sendForReview = async (previous, form) => {
    const busy = isIdBusy && isBillBusy ? "both papers" : isIdBusy ? "your photo ID" : isBillBusy ? "your tax bill or deed" : "";
    return busy ? { code: "UPLOADING", message: `Finish uploading ${busy} first.`, ok: false } : sendForReview(previous, form);
  };
  /** Takes back what nobody has asked the team to look at yet. */
  const remove = (paper: typeof papers.photoId): ReactNode => (review === "PENDING" || !paper?.removable ? null : (
    <ActionForm action={removePaper} fields={{ ...target, documentId: paper.id }} onSuccess={toNext}><SubmitButton className="button ghost sm">Remove</SubmitButton></ActionForm>
  ));
  if (way !== "PAPERS") return <><Match {...props} />{testing ? <Testing isTest={isTest} target={target} /> : null}</>;
  return (
    <>
      {review === "PENDING" ? <Alert title={isIdChecked ? "We're checking your paper." : "We're checking your papers."} tone="wait">You&apos;ll get a notification when it&apos;s done.</Alert>
        : status.kind === "REJECTED" ? <Alert title="Not verified yet." tone="bad">{status.reason}</Alert>
          : <p className="soft">{isIdChecked ? "Your ID is verified. One paper shows that this home is yours to sell. Only our team sees it." : "Two papers show that this home is yours to sell. Only our team sees them."}</p>}
      <div className={styles.uploads}>
        {isIdChecked ? null : <DocumentUpload
          current={toSend.photoId ? null : papers.photoId}
          hint="The owner's driver's license or passport, as a PDF or photo"
          label="Photo ID"
          onBusy={setIdBusy}
          purpose={{ ...target, evidence: "GOVERNMENT_ID", kind: "OWNERSHIP" }}
          remove={remove(papers.photoId)}
        />}
        {knownId && toSend.photoId && !isIdBusy ? (
          <ActionForm action={reusePhotoId} fields={target} onSuccess={toHeading}>
            <SubmitButton className="button ghost sm">Use the ID you sent for {knownId}</SubmitButton>
          </ActionForm>
        ) : null}
        <DocumentUpload
          current={toSend.address ? null : papers.address}
          hint="A property tax bill, deed or mortgage statement with the owner's name and this address. If a trust or a company owns it, add the page that names you."
          label="Tax bill or deed"
          name="Paper"
          onBusy={setBillBusy}
          purpose={{ ...target, evidence: "PROPERTY_ADDRESS_PROOF", kind: "OWNERSHIP" }}
          remove={remove(papers.address)}
        />
      </div>
      {review === "PENDING" ? null : (
        <ActionForm action={send} className={styles.send} fields={target} onSuccess={toHeading} refused={(refusal) => <Missing complete={complete} refusal={refusal} what={`${toSend.photoId} ${toSend.address}`} />}>
          <Word owns={owns} set={setOwns} />
          <SubmitButton className={complete && !isTest ? "button" : "button secondary"}>Send for review</SubmitButton>
        </ActionForm>
      )}
      {testing ? <Testing isTest={isTest} target={target} /> : null}
    </>
  );
}

/** Without papers: whoever lives in the home they sell is done with this. */
function Match({ ownership: { way }, price, target }: Props) {
  const [owns, setOwns] = useState(false);
  return (
    <>
      <p className="soft">
        {way === "ID" ? "If you live here, your ID is all we need. We compare it with county records. Otherwise you add one paper after it."
          : "Your ID is verified. We compare it with county records, which takes a moment."}
      </p>
      <ActionForm action={verifyOwnHome} className={styles.send} fields={target} onSuccess={toHeading}>
        <Word owns={owns} set={setOwns} />
        <SubmitButton>{way === "ID" ? "Verify with my ID" : "Verify this home"}</SubmitButton>
      </ActionForm>
      {way === "ID" && price ? <p className="meta">The ID check costs {price}, once for all your homes.</p> : null}
    </>
  );
}

const Word = ({ owns, set }: { owns: boolean; set: (owns: boolean) => void }) => (
  <Field group hideLabel hint="Claiming a home that isn't yours to sell may be illegal." label="Your word" name="statement">
    <div><label className="check"><input checked={owns} name="statement" onChange={(event) => set(event.target.checked)} type="checkbox" value="yes" />I own this home, or I may sell it for its owner.</label></div>
  </Field>
);

/** While only the team uses LiberDoor. */
const Testing = ({ isTest, target }: { isTest: boolean; target: HomeTarget }) => (
  <div className={styles.test}>
    <p className="meta">{isTest ? "You opened this home for testing." : "Testing: open this home for invites without papers."}</p>
    {isTest ? (
      <ConfirmButton action={endTestHome} className="button secondary sm" confirm="End the test" danger={false} fields={{ propertyId: target.homeId }} label="End the test" title="End the test?">
        <p>Its invites and chats go on hold until the home is really verified.</p>
      </ConfirmButton>
    ) : <TestApproval target={target} />}
  </div>
);

/**
 * Until a paper arrives: then it is no longer true. The form itself stays, because its button may be pressed in that moment.
 * Whoever pressed it too early, while a file was on its way, hears that it can go out now: nothing was sent.
 */
function Missing({ complete, refusal, what }: ComponentProps<typeof Refusal> & { complete: boolean; what: string }) {
  const [said, setSaid] = useState({ isOver: false, refusal, what });
  if (said.refusal !== refusal || said.what !== what) setSaid({ isOver: said.refusal === refusal, refusal, what });
  if (!said.isOver) return <Refusal refusal={refusal} />;
  return complete && refusal.code === "UPLOADING" ? <Alert live tone="wait">Everything is uploaded. Now send it for review.</Alert> : null;
}

/** While only the team uses LiberDoor. Everywhere the home then says that nobody checked it. */
export function TestApproval({ className = "button secondary sm", icon = false, target }: { className?: string; icon?: boolean; target: HomeTarget }) {
  return (
    <ConfirmButton action={testOwnHome} className={className} confirm="Test approval" danger={false} fields={target} label={icon ? <><Icon name="wrench" size={20} />Test approval</> : "Test approval"} title="Open this home for testing?">
      <p>You say that you own this home, or may sell it for its owner. Nobody checks it, and buyers see “{TEST_HOME}”.</p>
    </ConfirmButton>
  );
}

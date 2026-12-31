"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { date, money } from "../../lib/format";
import { giveMyselfTestBadge, withdraw } from "../../server/buyer/actions";
import type { Standing } from "../../server/buyer/verification";
import { Icon } from "../icon";
import { DocumentUpload } from "../upload/document-upload";
import { ConfirmButton } from "../ui/confirm-button";
import { Status } from "../ui/feedback";
import { ActionForm, SubmitButton } from "../ui/form";
import styles from "./verification.module.css";
import { wordsOf } from "./words";

type Props = {
  /** Offers the test badge. */
  canTest: boolean;
  /** Sellers find the profile. */
  isFound: boolean;
  /** For the photo ID: what the check at Stripe costs. It takes the place of a document. */
  price?: string | null;
  standing: Standing;
  /** How long a review usually takes, as a sentence. */
  time: string | null;
};

/**
 * One badge: where it stands, what to do, and the box with the document. The box is the same one in every state, so a
 * document that waits or counts can always be looked at, replaced and taken back in the same place.
 */
export function BadgeRow({ canTest, isFound, price = null, standing, time }: Props) {
  const { add, again, anchor, kind, loses, sentence, title, yours } = wordsOf(standing.type);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const paper = paperOf(standing);
  const counts = standing.state === "VERIFIED" && paper?.id === standing.document?.id;

  // The button that was pressed is gone after "Withdraw". The keyboard goes on at this row then.
  const now = `${standing.state} ${paper?.id}`;
  const known = useRef(now);
  useEffect(() => {
    if (known.current === now) return;
    known.current = now;
    if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true });
  }, [now]);

  const takeBack = paper ? (
    <ConfirmButton
      action={withdraw}
      className="button ghost sm"
      confirm="Withdraw"
      fields={{ documentId: paper.id, reviewed: counts ? "yes" : "no" }}
      label="Withdraw"
      title={`Withdraw your ${sentence}?`}
    >
      <p>{counts ? `${loses} ` : null}Nobody at LiberDoor will be able to open it.</p>
    </ConfirmButton>
  ) : null;

  return (
    <section aria-labelledby={`${anchor}-title`} className={`section ${styles.row}`} id={anchor}>
      <div className={styles.head}>
        <h2 id={`${anchor}-title`} ref={headingRef} tabIndex={-1}>{title}</h2>
        <State standing={standing} />
      </div>
      <Explanation isFound={isFound} price={price} standing={standing} time={time} />
      {price && (!paper || (standing.state === "VERIFIED" && standing.soon && !standing.next)) ? (
        standing.state !== "VERIFIED" || standing.soon ? <Link className={`button secondary ${styles.check}`} href="/account/identity?next=/buyer/badges">{standing.state === "NONE" ? "Verify my ID" : "Verify my ID again"}</Link> : null
      ) : (
        <DocumentUpload
          current={paper && { id: paper.id, name: paper.name ?? title }}
          label={paper ? yours : standing.state === "NONE" || standing.state === "VERIFIED" ? add : again}
          name={title}
          purpose={{ kind }}
          remove={takeBack}
        />
      )}
      {canTest && standing.state !== "VERIFIED" ? (
        <ActionForm action={giveMyselfTestBadge} className={styles.test}>
          <SubmitButton className="button secondary sm">Give myself a test badge</SubmitButton>
          <span className="meta">Only while LiberDoor is in testing. It says that nothing was checked, and ends after 24 hours.</span>
        </ActionForm>
      ) : null}
    </section>
  );
}

/** The document that waits or counts, the newer one of two. One that was turned down is out of the way. */
function paperOf(standing: Standing) {
  if (standing.state === "REVIEW") return standing;
  if (standing.state !== "VERIFIED") return null;
  return standing.next?.state === "REVIEW" ? standing.next : standing.document;
}

function State({ standing }: { standing: Standing }) {
  switch (standing.state) {
    case "NONE": return null;
    case "REVIEW": return <Status tone="wait">In review since {date(standing.sentAt)}</Status>;
    case "REJECTED": return <Status tone="bad">Not approved</Status>;
    case "ENDED": return <Status>Ended {date(standing.at)}</Status>;
    case "VERIFIED": {
      const until = standing.until ? ` until ${date(standing.until)}` : "";
      return standing.isTest ? <Status>Test, not verified</Status>
        : standing.wants ? <Status tone="wait">Covers homes up to {money(standing.covers!)}</Status>
        : standing.soon ? <Status tone="wait">Verified, but only{until}</Status>
          : <span className="mark"><Icon name="verified" size={18} />Verified{until}</span>;
    }
  }
}

/** What happened, and what counts for whoever has to add a document. */
function Explanation({ isFound, price, standing, time }: Pick<Props, "isFound" | "price" | "standing" | "time">) {
  const accepts = <p className="soft">{price ? `Stripe checks your ID and a selfie, for ${price}${standing.state === "ENDED" ? "" : " once"}.` : wordsOf(standing.type).accepts}</p>;
  switch (standing.state) {
    case "NONE": return accepts;
    case "REVIEW": return <p className="soft">{time} We&apos;ll let you know when it&apos;s checked.{isFound ? " Sellers can find you meanwhile." : ""}</p>;
    case "REJECTED": return <><Reason>{standing.reason}</Reason>{accepts}</>;
    case "ENDED": return <><Reason>{standing.reason ?? (price ? "Sellers see a check for a year. You can renew it to get your badge back." : "A document counts for a limited time. Add a current one to get your badge back.")}</Reason>{accepts}</>;
    case "VERIFIED": {
      if (standing.isTest) return <><p className="soft">Nothing was checked. The badge is labeled as a test everywhere, and ends by itself.</p>{accepts}</>;
      if (standing.wants) {
        return (
          <p className="soft">
            You look for homes up to {money(standing.wants)}, so sellers don&apos;t see this badge.{" "}
            {standing.next?.state === "REVIEW" ? <>Your new document is in review since <span className={styles.date}>{date(standing.next.sentAt)}</span>.</>
              : <><Link className="link" href="/buyer/profile">Change your budget</Link>, or add a document for a higher price.</>}
          </p>
        );
      }
      if (standing.next?.state === "REVIEW") return <p className="soft">Your new document is in review since <span className={styles.date}>{date(standing.next.sentAt)}</span>. The badge you have still counts.</p>;
      if (standing.next) return <><p><strong>Your new document wasn&apos;t approved.</strong> The badge you have still counts.</p><Reason>{standing.next.reason}</Reason></>;
      if (standing.soon) return <p className="soft">{price ? "You can renew it for another year." : "Add a new one in time, so your badge doesn't end."}</p>;
      return standing.covers === null ? null : <p className="soft">For homes up to {money(standing.covers)}. If your budget is higher, sellers don&apos;t see it.</p>;
    }
  }
}

const Reason = ({ children }: { children: ReactNode }) => (children ? <p>{children}</p> : null);

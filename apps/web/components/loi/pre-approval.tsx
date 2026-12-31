"use client";

import Link from "next/link";
import { useState } from "react";
import { isCovered } from "../../lib/badge-review";
import { money } from "../../lib/format";
import type { Evidence, Funds } from "../../server/loi/evidence";
import { useUnsaved } from "../homes/unsaved";
import { Icon } from "../icon";
import { toast } from "../ui/toast";
import { DocumentUpload } from "../upload/document-upload";
import styles from "./edit.module.css";

/** A letter with a loan needs a pre-approval. It says where the buyer stands, and takes the lender's letter right here. */
export function PreApproval({ evidence: { ready, words } }: { evidence: Evidence }) {
  // Whoever uploads it here sees that it has arrived, and the keyboard keeps its place.
  const [asked] = useState(!ready);
  const stand = ready
    ? <p className={styles.ready}><Icon name="check" size={20} />{words}</p>
    : <p>{words} Only LiberDoor sees it. <Link className="link" href="/buyer/badges" target="_blank">How this works</Link></p>;
  if (!asked) return stand;
  return (
    <div className={styles.edit} id="pre-approval">
      <div aria-live="polite">{stand}</div>
      <DocumentUpload label="Pre-approval letter" purpose={{ kind: "PRE_APPROVAL" }} />
    </div>
  );
}

/** The same beside a letter: nothing while it is there, and from the moment it is missing also that it has come. */
export function MissingPreApproval({ className, evidence }: { className?: string; evidence: Evidence }) {
  const [wasMissing, setWasMissing] = useState(!evidence.ready);
  if (!evidence.ready && !wasMissing) setWasMissing(true);
  return wasMissing ? <div className={className}><PreApproval evidence={evidence} /></div> : null;
}

/** For a button that needs the pre-approval first: it leads to where that is uploaded, and says so. */
export function useToPreApproval() {
  const { dirty, held } = useUnsaved();
  return () => {
    const card = document.getElementById("pre-approval");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
    Array.from(card?.querySelectorAll("button") ?? []).at(-1)?.focus({ preventScroll: true });
    toast(held && !dirty ? "Your pre-approval letter is still on its way." : "Upload your pre-approval letter first.");
  };
}

/** Cash needs no paper, but a seller likes to know that it is there. `other` is their first name, `price` the one of this letter. */
export function ProofOfFunds({ funds: { covers, state: funds }, other, price }: { funds: Funds; other: string; price: number | null }) {
  const [asked] = useState(funds === "MISSING");
  const isShort = !isCovered(covers, price);
  const stand = isShort
    ? <p>Your proof of funds covers homes up to {money(covers!)}, so {other} doesn&apos;t see “Verified funds” beside this price. If you want, add a statement for more.</p>
    : funds === "MISSING"
    ? <p>If you want, show that you have the money. Once LiberDoor has checked it, {other} sees “Verified funds” beside your letter, never the document.</p>
    : <p className={styles.ready}><Icon name="check" size={20} />{funds === "CHECKED" ? `${other} sees “Verified funds” beside your letter.` : `Your proof of funds is waiting for review. Then ${other} sees “Verified funds” beside your letter.`}</p>;
  if (!asked && !isShort) return stand;
  return (
    <div className={styles.edit}>
      <div aria-live="polite">{stand}</div>
      <DocumentUpload hint="A current statement from your bank or investment account, with your name and the amount." label="Proof of funds" purpose={{ kind: "VERIFIED_FUNDS" }} />
    </div>
  );
}

"use client";

import type { LoiRole, LoiTerms } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { sendLoi } from "../../server/loi/actions";
import { call } from "../ui/call";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, LeaveButton, Refusal, SubmitButton } from "../ui/form";
import { readLetter } from "./fields";
import { firstLetterInShort } from "./glance";
import { LetterLine, LetterLines } from "./letter-parts";
import moneyStyles from "./money.module.css";
import { signed, type Sums } from "./sums";
import { BesideTour, useAnswerBy, type Tour } from "./use-answer-by";
import type { Draft } from "./use-draft";

/**
 * The last look before a version goes out: what it comes to, what is different, and what happens next. Once it is out it
 * stays here, busy, until the letter takes the place of the editor.
 */
export function Review({ base, compared, correcting, draft, letterId, onClose, other, role, sequence, submit, sums, terms, tour }: {
  /** Null for a first letter. */
  base: LoiTerms | null;
  compared: string | null;
  /** It takes the place of a version the other person has not answered yet. */
  correcting: boolean;
  draft: Draft;
  letterId: string;
  onClose: () => void;
  /** First name. */
  other: string;
  role: LoiRole;
  sequence: number;
  submit: "Submit LOI" | "Submit counter";
  sums: Sums;
  /** Exactly what will be sent. */
  terms: LoiTerms;
  tour: Tour;
}) {
  // Pressing twice, or again after the connection was lost, is the same request.
  const [actionId] = useState(() => crypto.randomUUID());
  const until = useAnswerBy();
  const rows = base ? readLetter(terms, base, role).flatMap((part) => part.rows).filter(({ changed }) => changed) : firstLetterInShort(terms);

  const send = (_: unknown, form: FormData) => draft.submit((version) => {
    form.set("version", String(version));
    return call(sendLoi, form);
  });

  return (
    <Dialog onClose={onClose} open title={submit === "Submit LOI" ? `Your LOI to ${other}` : `Your counter to ${other}`}>
      {/* Of another device a dialog tells, see Elsewhere. */}
      <ActionForm action={send} fields={{ actionId, letterId, sequence }} refused={(refusal) => (refusal.code === "DRAFT_CHANGED" ? null : <Refusal refusal={refusal} />)}>
        <DialogBody>
          <div>
            <p className="soft">{sums.label}</p>
            <p className={moneyStyles.total}>{sums.total === null ? "Not worked out" : signed(sums.total)}</p>
            {sums.beside.map((words) => <p className="meta" key={words}>{words}</p>)}
            {compared ? <p className="meta">{compared}</p> : null}
            <p className="meta">Only you see this sum.</p>
          </div>
          {rows.length ? <LetterLines>{rows.map((row) => <LetterLine key={row.key} row={{ ...row, changed: false }} />)}</LetterLines> : <p>The same terms as before.</p>}
          <p>{correcting ? `This replaces the version ${other} has now. ` : ""}{other} {base ? "" : "sees your legal name and contact details, and "}can reply until {until}.</p>
          <BesideTour tour={tour} />
          <p className="fine">This is not an offer, a contract or a signature.</p>
        </DialogBody>
        <DialogFoot>
          <LeaveButton onClick={onClose}>Keep editing</LeaveButton>
          <SubmitButton>{submit}</SubmitButton>
        </DialogFoot>
      </ActionForm>
    </Dialog>
  );
}

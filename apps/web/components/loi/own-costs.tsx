"use client";

import { usualOtherCosts } from "@liber/validators/src/loi-money";
import type { LoiAmount } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { money } from "../../lib/format";
import { noteCosts } from "../../server/loi/actions";
import { call } from "../ui/call";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, LeaveButton, SubmitButton } from "../ui/form";
import { amountAt } from "./fields";
import { askAgain } from "./lines";
import type { OwnCostsAccess } from "./money-panel";
import { setPayoff } from "./payoff";
import { COMMISSION, MONEY } from "./typed";
import { TypedField } from "./typed-field";

/** What only this person knows: it counts in their sums and stands in no letter. */
export function OwnCostsDialog({ access: { homeId, letterId, own, price, role }, onClose, payoff }: { access: OwnCostsAccess; onClose: () => void; payoff: number | null }) {
  const [agent, setAgent] = useState<LoiAmount | null>(own.agent);
  const [other, setOther] = useState(own.other);
  const [owed, setOwed] = useState(payoff);
  const selling = role === "SELLER";

  async function save() {
    if (agent && price && amountAt(agent, price) > price) {
      const message = "That is more than the price.";
      return { code: "INVALID", errors: { agent: message }, message, ok: false } as const;
    }
    const result = await call(noteCosts, { agentBps: agent && "bps" in agent ? agent.bps : "", agentCents: agent && "cents" in agent ? agent.cents : "", letterId, otherCents: other ?? "" });
    if (result.ok && selling) setPayoff(homeId, owed);
    return result;
  }

  return (
    <Dialog onClose={onClose} open title="Your own costs">
      <ActionForm action={save} onSuccess={onClose}>
        <DialogBody>
          <p className="soft">Only you see these. They count in every letter for this home.</p>
          {selling ? (
            <TypedField
              hint={agent && "bps" in agent && price ? money(amountAt(agent, price) / 100) : undefined} kind={COMMISSION} label="Your agent's commission" name="agent" onValue={setAgent}
              placeholder="2.5% or 25,000" starts value={agent}
            />
          ) : null}
          <TypedField
            hint={price ? `Notary, recording and couriers. Empty means our estimate of ${money(usualOtherCosts(price) / 100)}.` : "Notary, recording and couriers."} kind={MONEY} label="Other closing costs"
            name="other" onValue={setOther} starts={!selling} value={other}
          />
          {selling ? <TypedField hint="Stays on this page and is not saved." kind={MONEY} label="What you still owe on the home" name="owed" onValue={setOwed} value={owed} /> : null}
        </DialogBody>
        <DialogFoot>
          <LeaveButton onClick={onClose} />
          <SubmitButton onClick={(event) => { if (askAgain(event.currentTarget.form)) event.preventDefault(); }}>Save</SubmitButton>
        </DialogFoot>
      </ActionForm>
    </Dialog>
  );
}

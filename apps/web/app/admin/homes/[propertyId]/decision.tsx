import { HOME_REJECTIONS, HOME_REVOCATIONS, isOurMistake, labelOf, wrongPaper } from "@liber/validators";
import type { ReactNode } from "react";
import { DecideButton } from "../../../../components/admin/decide-button";
import { DecisionBar } from "../../../../components/admin/decision-bar";
import { PressButton } from "../../../../components/admin/press-button";
import { reasonsFrom } from "../../../../components/admin/reasons";
import { Ago } from "../../../../components/ui/time";
import { holdText } from "../../../../lib/admin-text";
import { firstName } from "../../../../lib/person";
import { approveHome, rejectHome } from "../../../../server/admin/actions";
import type { HomeCase } from "../../../../server/verification/home-case";

/** What the seller has to do after each reason. With an ID that Stripe has checked there is only one paper to send. */
const AGAIN = { GOVERNMENT_ID: "Only the photo ID has to be sent again.", PROPERTY_ADDRESS_PROOF: "Only the tax bill or deed has to be sent again." } as const;
const whatFollows = ({ checked, papers }: HomeCase) => (reason: string) => {
  if (isOurMistake(reason)) return "It goes back to the desk. Nothing has to be sent again.";
  if (!papers.photoId && checked) return `The tax bill or deed has to be sent${papers.address ? " again" : ""}.`;
  const about = wrongPaper(reason);
  return about ? AGAIN[about] : "Both papers have to be sent again.";
};
const TAKEN = labelOf(HOME_REJECTIONS, "ADDRESS_TAKEN");
/** Nothing is wrong with a photo ID that nobody has sent. */
const fitting = ({ papers }: HomeCase) => HOME_REJECTIONS.filter(({ value }) =>
  (value === "CHECKED_NAME" ? !papers.photoId : papers.photoId || (value !== "ID_NAME" && wrongPaper(value) !== "GOVERNMENT_ID")));

/** What can be decided about this home now, and what it means for its seller. */
export function HomeDecision({ fields, home }: { fields: Record<string, string>; home: HomeCase }) {
  const { archived, attestedAt, checked, decisions: [latest], mine, owner, papers, rival, status, unfinished } = home;
  const name = firstName(owner);
  const reader = `${name} reads this.`;
  const last = latest && !latest.forOldAddress ? latest : null;
  const by = last ? <>{last.by ? <> by <strong>{last.by}</strong></> : " with county records"}, <Ago at={last.at} sentence /></> : null;
  const missing = { address: !papers.address, photoId: !papers.photoId && !checked };
  const bar = (note: ReactNode, { approve, other }: { approve?: ReactNode; other?: ReactNode } = {}) =>
    <DecisionBar looked={Boolean(approve)} note={note}>{!mine && (approve || other) ? <>{other}{approve}</> : null}</DecisionBar>;

  if (archived && status !== "APPROVED") return bar(<>{name} has archived this home. There is nothing to decide.</>);
  if (status === "NOT_SUBMITTED") return bar(<>{name} hasn&apos;t sent this home for a review yet.</>);
  if (mine && status === "PENDING") return bar(<>This is your own. Another admin decides it.</>);
  if (status === "APPROVED") {
    // Nothing goes back to the desk that would lack a paper there, and no paper was wrong that nobody has sent.
    const reasons = HOME_REVOCATIONS.filter(({ value }) => {
      const about = wrongPaper(value);
      return about ? (about === "GOVERNMENT_ID" ? papers.photoId : papers.address) : !isOurMistake(value) || (!missing.address && !missing.photoId);
    });
    return bar(<>Verified{by}.</>, {
      other: (
        <DecideButton action={rejectHome} confirm="Take back" fields={fields} label="Take back" letter="R" reader={reader} reasons={reasonsFrom(reasons, whatFollows(home))} title="Take the approval back">
          {name} can&apos;t invite buyers with this home until it is verified again.{holdText(unfinished)}
        </DecideButton>
      ),
    });
  }
  if (owner.suspended) return bar(<>{name}&apos;s account is suspended. This waits until it is active again.</>);
  const isIncomplete = missing.address || missing.photoId || !attestedAt;
  if (status === "PENDING" && isIncomplete) return bar(<>{name} still has to {!attestedAt ? "confirm that this home is theirs to sell" : `send the ${missing.photoId ? "photo ID" : "tax bill or deed"}`}.</>);

  const reject = (label: string, title: string, first?: string | null) => (
    <DecideButton action={rejectHome} confirm="Reject" fields={fields} first={first} label={label} letter="R" reader={reader} reasons={reasonsFrom(fitting(home), whatFollows(home))} title={title}>
      {name} can send {papers.photoId ? "new papers" : "a new paper"} and gets another review.
    </DecideButton>
  );
  // Once it is decided there is nothing that has to be pressed.
  const approve = isIncomplete || rival?.verified ? null
    : <PressButton action={approveHome} className={status === "PENDING" ? "button" : "button secondary"} fields={fields} letter="A" looked>Approve</PressButton>;
  if (status === "REJECTED") {
    return bar(<>{last?.what === "TAKEN_BACK" ? "Approval taken back" : "Rejected"}{by}{last?.reason ? <>: {last.reason}</> : "."}</>, { approve, other: reject("Change reason", "Change the reason", last?.reason) });
  }
  return bar(
    rival?.verified ? <>Only one of the two can be right.</>
      : owner.opens || owner.access === "APPROVED" ? <>Approving lets {name} see whole profiles and invite buyers with this home.</>
        : <>{name} can invite buyers with this home once the seller account is approved again too.</>,
    { approve, other: reject("Reject", "Reject this home", rival?.verified ? TAKEN : null) },
  );
}

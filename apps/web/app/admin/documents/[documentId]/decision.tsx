import { BADGES, DOCUMENT_REJECTIONS, labelOf } from "@liber/validators";
import Link from "next/link";
import type { ReactNode } from "react";
import { ApproveDocument } from "../../../../components/admin/approve-document";
import { DecideButton } from "../../../../components/admin/decide-button";
import { DecisionBar } from "../../../../components/admin/decision-bar";
import { PressButton } from "../../../../components/admin/press-button";
import { badgeEndings, reasonsFrom } from "../../../../components/admin/reasons";
import { Ago } from "../../../../components/ui/time";
import { isCovered } from "../../../../lib/badge-review";
import { date, dayKey, money } from "../../../../lib/format";
import { firstName } from "../../../../lib/person";
import { approveDocument, rejectDocument } from "../../../../server/admin/actions";
import type { DocumentCase } from "../../../../server/verification/document-case";

const dayText = (day: string) => date(`${day}T12:00:00Z`);

/** What can be decided about this paper now, and what it means for the buyer. `open` is false while private documents are shut. */
export function DocumentDecision({ fields, found, open }: { fields: Record<string, string>; found: DocumentCase; open: boolean }) {
  const { badge, decided, ended, longest, mine, newer, older, owner, paper, profile, rule } = found;
  const name = firstName(owner);
  const wants = profile.wishes.budgetMax;
  const badgeName = labelOf(BADGES, rule.badge);
  const by = decided ? <> by <strong>{decided.by}</strong>, <Ago at={decided.at} sentence /></> : null;
  const said = (reason: string | null) => (reason ? <>: {reason}</> : ".");
  const reader = `${name} reads this.`;
  const bar = (note: ReactNode, { approve, other }: { approve?: ReactNode; other?: ReactNode } = {}) =>
    <DecisionBar looked={Boolean(approve)} note={note}>{!mine && (approve || other) ? <>{other}{approve}</> : null}</DecisionBar>;

  if (paper.status === "WITHDRAWN") return bar(<>{name} took this document back. There is nothing to decide.</>);
  if (mine && paper.status === "PENDING") return bar(<>This is your own. Another admin decides it.</>);
  if (badge) {
    const counts = <>Approved{by}. The badge counts {badge.covers === null ? "" : `for homes up to ${money(badge.covers)} `}until {dayText(badge.day)}.</>;
    return bar(isCovered(badge.covers, wants) ? counts : <>{counts} {name} looks for homes up to {money(wants!)}, so sellers don&apos;t see it.</>, {
      other: (
        <>
          <DecideButton action={rejectDocument} confirm="End badge" fields={fields} label="End badge" letter="R" reader={reader} reasons={badgeEndings(!newer)} title={`End the badge ${badgeName}`}>
            Sellers no longer see it. {name} can send another document.
          </DecideButton>
          {open && rule.dated ? <ApproveDocument className="button secondary" covers={badge.covers} day={badge.day} fields={fields} label="Change badge" longest={longest} name={name} rule={rule} wants={wants} /> : null}
        </>
      ),
    });
  }
  if (newer) {
    return bar(<>{name} has sent a newer one since.</>, { other: <Link aria-keyshortcuts="A" className="button" href={fields.show ? `${newer.href}?show=${fields.show}` : newer.href}>Open the newer one</Link> });
  }
  if (owner.suspended) return bar(<>{name}&apos;s account is suspended. This waits until it is active again.</>);
  if (!open) return bar(<>Private documents can&apos;t be opened at the moment, so this has to wait.</>);

  // Once it is decided there is nothing that has to be pressed.
  const className = paper.status === "PENDING" ? "button" : "button secondary";
  const approve = (label: string) => (rule.dated
    ? <ApproveDocument className={className} covers={wants} fields={fields} label={label} longest={longest} name={name} rule={rule} wants={wants} />
    : <PressButton action={approveDocument} className={className} fields={{ ...fields, noDate: "on" }} letter="A" looked>{label}</PressButton>);
  // It counts from the day it was approved for the first time, so that day can be over.
  const counts = longest >= dayKey(new Date());
  if (paper.status === "APPROVED") {
    return bar(<>Approved{by}. The badge ended{ended ? <> <Ago at={ended.at} sentence />{said(ended.reason)}</> : "."}</>, counts ? { approve: approve("Approve again") } : {});
  }
  const reject = (label: string, title: string, first?: string | null) => (
    <DecideButton
      action={rejectDocument}
      confirm="Reject"
      fields={fields}
      first={first}
      label={label}
      letter="R"
      reader={reader}
      reasons={reasonsFrom(DOCUMENT_REJECTIONS.filter((reason) => !("for" in reason) || (reason.for as readonly string[]).includes(rule.value)))}
      title={title}
    >
      {name} can send another one.
    </DecideButton>
  );
  if (paper.status === "REJECTED") {
    // Whoever ends a badge turns its paper down with the same words.
    const what = ended?.reason && ended.reason === paper.reason ? "Badge ended" : "Rejected";
    return bar(<>{what}{by}{said(paper.reason)}</>, { approve: counts ? approve("Approve") : null, other: reject("Change reason", "Change the reason", paper.reason) });
  }
  return bar(
    older ? <>{name} has the badge <strong>{badgeName}</strong>{older.expiresAt ? ` until ${date(older.expiresAt)}` : ""}. Approving replaces it.</>
      : <>Approving gives {name} the badge <strong>{badgeName}</strong>{rule.dated ? "" : ` until ${dayText(longest)}`}.</>,
    { approve: approve("Approve"), other: reject("Reject", `Reject this ${rule.sentence}`) },
  );
}

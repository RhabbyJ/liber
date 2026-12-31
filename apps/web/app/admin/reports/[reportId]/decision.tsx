import { PROFILE_HIDINGS, REPORT_DISMISSALS, SUSPENSIONS, type ReportStep } from "@liber/validators";
import { DecideButton } from "../../../../components/admin/decide-button";
import { DecisionBar } from "../../../../components/admin/decision-bar";
import { PressButton } from "../../../../components/admin/press-button";
import { reasonsFrom } from "../../../../components/admin/reasons";
import { TakeAction } from "../../../../components/admin/take-action";
import { Ago } from "../../../../components/ui/time";
import { dealsText, hideText, suspendText } from "../../../../lib/admin-text";
import { firstName } from "../../../../lib/person";
import { actOnReport, dismissReport, showMessage } from "../../../../server/admin/actions";
import type { ReportCase } from "../../../../server/admin/report-case";

/** What can still be done about this report, and who hears about it. */
export function ReportDecision({ fields, found }: { fields: Record<string, string>; found: ReportCase }) {
  const { chat, decided, hidden, mine, page, reported, reporter, showsAgain, status, unfinished } = found;
  const [name, other] = [firstName(reported), firstName(reporter)];
  const by = decided ? <>{status === "DISMISSED" ? "Dismissed" : "Decided"} by <strong>{decided.by}</strong>, <Ago at={decided.at} sentence />{decided.words ? `: ${decided.words}` : "."}</> : null;
  if (mine) return <DecisionBar note={by ?? "This is your own. Another admin decides it."} />;
  const ends = dealsText(unfinished);
  const steps: { hint: string; value: ReportStep }[] = chat ? [
    ...hidden ? [] : [{ hint: "Neither of them can read it anymore.", value: "HIDE" as const }],
    ...chat.canEnd ? [{ hint: "For good. Both are told that it has ended.", value: "END" as const }] : [],
    ...reported.suspended ? [] : [{ hint: `Logs ${name} out everywhere${ends ? ` and ends ${ends} for good` : ""}.`, value: "SUSPEND" as const }],
  ] : [];
  // Dismissing it undoes nothing but the hiding.
  const dismissing = [
    ...showsAgain ? [`The ${showsAgain} shows again.`] : page && hidden && !reported.suspended ? ["The profile stays hidden."] : [],
    ...reported.suspended ? [`${name}'s account stays suspended.`] : decided && chat && !chat.canEnd ? ["The chat stays ended."] : [],
  ].join(" ") || `Nothing happens to ${name}.`;
  const main = decided ? "button secondary" : "button";
  return (
    <DecisionBar note={by ?? <>{other} hears that we looked at it. {name} isn&apos;t told who reported it.</>}>
      {chat && decided && hidden ? <PressButton action={showMessage} className="button secondary" fields={fields}>Show the message again</PressButton> : null}
      {status === "DISMISSED" ? null : (
        <DecideButton
          action={dismissReport}
          confirm="Dismiss"
          danger={false}
          fields={fields}
          label={decided ? "Dismiss after all" : "Dismiss"}
          letter="D"
          reader="Only admins read this."
          reasons={reasonsFrom(REPORT_DISMISSALS.filter(({ value }) => chat || value !== "MISUNDERSTANDING"))}
          title="Dismiss this report"
        >
          {dismissing}
        </DecideButton>
      )}
      {steps.length ? <TakeAction className={main} fields={fields} name={name} steps={steps} /> : null}
      {page && !reported.suspended ? (
        <>
          <DecideButton
            action={actOnReport}
            confirm="Suspend"
            fields={{ ...fields, steps: "SUSPEND" }}
            label="Suspend"
            reader={`${name} reads this when logging in.`}
            reasons={reasonsFrom(SUSPENSIONS)}
            title={`Suspend ${reported.name}`}
          >
            {suspendText(name, unfinished)}
          </DecideButton>
          {hidden || reported.closed ? null : (
            <DecideButton
              action={actOnReport}
              className={main}
              confirm="Hide"
              fields={{ ...fields, steps: "HIDE_PROFILE" }}
              label="Hide profile"
              letter="A"
              reader={`${name} reads this.`}
              reasons={reasonsFrom(PROFILE_HIDINGS)}
              title="Hide this buyer profile"
            >
              {hideText(name, page.unfinished)}
            </DecideButton>
          )}
        </>
      ) : null}
    </DecisionBar>
  );
}

import { PROFILE_HIDINGS, SELLER_REJECTIONS } from "@liber/validators";
import { DecideButton } from "../../../../components/admin/decide-button";
import { DecisionBar } from "../../../../components/admin/decision-bar";
import { PressButton } from "../../../../components/admin/press-button";
import { reasonsFrom } from "../../../../components/admin/reasons";
import { Ago } from "../../../../components/ui/time";
import { shownText } from "../../../../lib/admin-text";
import { firstName } from "../../../../lib/person";
import { approveSeller, hideProfile, rejectSeller, showProfile } from "../../../../server/admin/actions";
import type { PersonPage } from "../../../../server/admin/person";

/**
 * What waits about this person, one thing after the other: first what the list of the desk (`show`) is about that this was
 * opened from. Each one has a bar of its own (`key`), so the next question takes no press in its first second either.
 */
export function PersonDecision({ found: { buyer, mine, person, seller, suspended }, show }: { found: PersonPage; show?: string }) {
  const name = firstName(person);
  const from: Record<string, string> = show ? { show } : {};
  const asks = !suspended && seller?.access.status === "PENDING";
  const changed = !suspended && buyer?.hidden?.changedAt;
  if (mine && (asks || changed)) return <DecisionBar note="This is your own. Another admin decides it." />;
  if (asks && !(changed && show === "profiles")) {
    const fields = { ...from, seen: seller.seen, userId: person.id };
    return (
      <DecisionBar key="seller" note={!seller.access.at ? `The first verified home lets ${name} look for buyers. Approving does it now.` : <>{seller.since ? <>{seller.access.reason ? "Asked again " : seller.access.by ? `Taken back by ${seller.access.by} ` : "Asked "}<Ago at={seller.since} sentence />. </> : null}Approving lets {name} look for buyers.</>}>
        <DecideButton action={rejectSeller} confirm="Reject" fields={fields} first={seller.access.reason} label="Reject" letter="R" reader={`${name} reads this.`} reasons={reasonsFrom(SELLER_REJECTIONS)} title={`Reject ${person.name}`}>
          {name} can still add homes, and can ask again.
        </DecideButton>
        <PressButton action={approveSeller} fields={fields} letter="A">{changed ? "Approve as seller" : "Approve"}</PressButton>
      </DecisionBar>
    );
  }
  if (changed) {
    const fields = { ...from, buyerProfileId: buyer.profileId, seen: buyer.seen };
    return (
      <DecisionBar key="profile" note={<>{name} changed the hidden profile <Ago at={changed} sentence />. {shownText(name, buyer.status, buyer.unfinished)}</>}>
        <DecideButton action={hideProfile} confirm="Keep hidden" fields={fields} first={buyer.hidden?.reason} label="Keep hidden" letter="R" reader={`${name} reads this.`} reasons={reasonsFrom(PROFILE_HIDINGS)} title="Keep this profile hidden">
          It comes back to you when {name} changes it again.
        </DecideButton>
        <PressButton action={showProfile} fields={fields} letter="A">{asks ? "Show profile again" : "Show again"}</PressButton>
      </DecisionBar>
    );
  }
  return <DecisionBar />;
}

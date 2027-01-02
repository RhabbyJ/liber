import { PLANS } from "@liber/validators";
import Link from "next/link";
import { money } from "../../lib/format";
import type { ListFull } from "../../server/homes/add";
import { goToPlan } from "../../server/plans/actions";
import { ActionForm, SubmitButton } from "../ui/form";
import { GetPlan } from "./get-plan";

/** What a seller can do whose list is full: the plan that has room for one more, or fewer homes. `here` is where they come back to from Stripe. */
export function NoRoom({ full: { archive, homes, isPaying, plan, room }, here }: { full: ListFull; here: string }) {
  const more = plan && PLANS[plan];
  return (
    <div className="stack">
      {homes > room ? <p>You have {homes}. They all stay as they are.</p> : null}
      {more ? <p>{more.name} has room for {more.homes}, for {money(more.price)} a month until you cancel.</p> : null}
      <p className="soft">{more ? "Or archive" : "Archive"} {archive === 1 ? "a home" : `${archive} homes`} first. Open invites and chats about {archive === 1 ? "it" : "them"} end then.</p>
      <div className="cluster">
        {!plan || !more ? null : isPaying ? <ActionForm action={goToPlan} fields={{ next: here, plan }}><SubmitButton className="button lg">Change to {more.name}</SubmitButton></ActionForm> : <GetPlan className="button lg" next={here} plan={plan} />}
        <Link className={`button lg${more ? " secondary" : ""}`} href="/seller/properties">Archive a home</Link>
      </div>
    </div>
  );
}

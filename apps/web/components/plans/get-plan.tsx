"use client";

import { PLANS, type PaidPlan } from "@liber/validators";
import { money } from "../../lib/format";
import { goToPlan } from "../../server/plans/actions";
import { ConfirmButton } from "../ui/confirm-button";

/** Begins a plan. What it costs every month is said, and agreed to, before anybody is asked for a card: in California the law wants that. */
export function GetPlan({ className, next, plan }: { className: string; next: string; plan: PaidPlan }) {
  const { name, price } = PLANS[plan];
  const monthly = money(price);
  return (
    <ConfirmButton action={goToPlan} className={className} confirm="Continue to payment" danger={false} fields={{ asks: "yes", plan, ...(next ? { next } : {}) }} label={`Get ${name}`} title={`Get ${name} for ${monthly} a month`}>
      <p>You pay {monthly} today. After that, your card is charged {monthly} every month until you cancel.</p>
      <p>You can cancel anytime with &quot;Manage plan&quot; on the pricing page. You then keep {name} until the end of the month you paid for.</p>
      <label className="check"><input name="agreed" type="checkbox" value="yes" />Charge my card {monthly} every month until I cancel.</label>
    </ConfirmButton>
  );
}

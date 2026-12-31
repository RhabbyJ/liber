"use server";

import { PAID_PLANS } from "@liber/validators";
import { redirect } from "next/navigation";
import { z } from "zod";
import * as input from "../account/input";
import { action } from "../core/action";
import { planPage } from "./plans";

/** On to Stripe: to begin a plan, to change to another one, or without `plan` to manage the one that is there. */
export const goToPlan = action({
  input: z.object({ next: input.next, plan: z.enum(PAID_PLANS).optional() }), limit: { max: 30, name: "plan", per: 86_400 }, name: "plan.choose", role: "SELLER",
}, async ({ input: { next, plan }, user }) => redirect(await planPage(user.id, plan, next)));

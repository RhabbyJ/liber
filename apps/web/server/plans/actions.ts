"use server";

import { PAID_PLANS } from "@liber/validators";
import { redirect } from "next/navigation";
import { z } from "zod";
import * as input from "../account/input";
import { action } from "../core/action";
import { buyPass } from "./passes";

/** On to Stripe, to pay for a pass. */
export const choosePlan = action({
  input: z.object({ next: input.next, plan: z.enum(PAID_PLANS) }), limit: { max: 20, name: "plan", per: 86_400 }, name: "plan.choose", role: "SELLER",
}, async ({ input: { next, plan }, user }) => redirect(await buyPass(user.id, plan, next)));

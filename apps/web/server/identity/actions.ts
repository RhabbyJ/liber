"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import * as input from "../account/input";
import { action } from "../core/action";
import { continueCheck, takeNameOnId } from "./check";

const DAY = 86_400;

/** On to Stripe, to pay or to show the ID. Every try costs LiberDoor something, so there is an end to them. */
export const goToCheck = action({
  input: z.object({ next: input.next }), limit: { max: 15, name: "id-check", per: DAY }, name: "identity.continue",
}, async ({ input: { next }, user }) => {
  const url = await continueCheck(user.id, next);
  if (url) redirect(url);
  refresh(); // it went on in the meantime, and the page says how
});

export const takeName = action({ input: z.object({}), limit: { max: 20, name: "id-check-name", per: DAY }, name: "identity.name" }, async ({ user }) => {
  await takeNameOnId(user.id);
  refresh();
  return { message: "Name changed" };
});

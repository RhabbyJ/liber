"use client";

import { useSearchParams } from "next/navigation";
import { useOwnAddress } from "../ui/overlay";
import { loginTitle } from "./what-for";

// They read the address, so they say the same while the form is still on its way, and nothing moves when it comes.

/** What somebody logs in for. */
export function LoginTitle() {
  return loginTitle(useOwnAddress().search.get("next"));
}

/** For somebody who did not ask to log in, see app/login/again/route.ts. */
const WHY = new Map([["code", "Log in first. Then you can enter your code."], ["ended", "You've been logged out."]]);

export function LoginReason() {
  return WHY.get(useSearchParams().get("why") ?? "");
}

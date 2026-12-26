"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { continueHere } from "../../server/account/actions";
import { call } from "../ui/call";
import { Alert } from "../ui/feedback";
import { useSending } from "../ui/sending";
import { AuthLink } from "./auth-link";

const EVERY_MS = 5_000;

/** Moves on by itself once the link in the mail was opened, in another tab or on another device. */
export function WaitForLink() {
  const router = useRouter();
  const [, send] = useSending();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let busy = false;
    let done = false;

    async function ask() {
      if (busy || done || document.hidden) return;
      busy = true;
      try {
        const { state } = await (await fetch("/signup/verify/state", { cache: "no-store" })).json() as { state?: string };
        if (done) return;
        if (state === "gone") { done = true; router.refresh(); }
        if (state === "confirmed") {
          done = true;
          send(async () => {
            const result = await call(continueHere);
            // Without an answer the next round asks again.
            if (result.ok || result.code === "UNANSWERED") done = false;
            else setProblem(result.message);
          });
        }
      } catch { /* The next time may get through. */ } finally { busy = false; }
    }

    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("focus", ask);
    return () => {
      done = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("focus", ask);
    };
  }, [router, send]);

  return problem ? <Alert action={<AuthLink href="/login">Log in</AuthLink>} live tone="bad">{problem}</Alert> : null;
}

"use client";

import { useRef } from "react";
import { countOf } from "../../lib/format";
import type { whatCloses } from "../../server/account/closing";
import { closeMyAccount } from "../../server/account/settings";
import { ConfirmButton } from "../ui/confirm-button";
import { Words } from "../ui/words";
import styles from "./account.module.css";

/** Ends the account, and then this session like any other: /logout also empties what the browser has kept. */
export function CloseAccount({ ends: { hasDeals, hasProfile, homes, plan }, support }: { ends: Awaited<ReturnType<typeof whatCloses>>; support: string | null }) {
  const out = useRef<HTMLFormElement>(null);
  return (
    <>
      <ConfirmButton action={closeMyAccount} className="button secondary sm" confirm="Close my account" label="Close account" onSuccess={() => out.current?.submit()} title="Close your account?">
        <ul className={styles.lines}>
          {hasProfile ? <li>Your profile goes offline.</li> : null}
          {homes ? <li>Your {homes === 1 ? "home goes" : `${countOf(homes, "home")} go`} offline.</li> : null}
          {hasDeals ? <li>Your open invites and chats end for good, with their tours and letters.</li> : null}
          {plan ? <li>Your {plan} plan ends. You aren&apos;t charged again, and the days you&apos;ve paid for aren&apos;t refunded.</li> : null}
          <li>You&apos;re logged out on every device.</li>
        </ul>
        <p>
          In 30 days we delete your profile, homes, photos and papers for good. The people you talked with keep those chats and letters.{" "}
          <Words text={support ? `If you want to come back before that, or want it deleted sooner, write to ${support}.` : "Until then only we can open the account again."} />
        </p>
      </ConfirmButton>
      <form action="/logout" hidden method="post" ref={out}><input name="closed" type="hidden" value="yes" /></form>
    </>
  );
}

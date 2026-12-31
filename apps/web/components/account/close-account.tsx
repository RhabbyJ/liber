"use client";

import { useRef } from "react";
import { closeMyAccount } from "../../server/account/settings";
import { ConfirmButton } from "../ui/confirm-button";

/** Ends the account, and then this session like any other: /logout also empties what the browser has kept. */
export function CloseAccount() {
  const out = useRef<HTMLFormElement>(null);
  return (
    <>
      <ConfirmButton action={closeMyAccount} className="button secondary sm" confirm="Close my account" label="Close account" onSuccess={() => out.current?.submit()} title="Close your account?">
        <p>Your profile and homes go offline, and your invites and chats end. A pass you have ends with it. You&apos;re logged out everywhere.</p>
      </ConfirmButton>
      <form action="/logout" hidden method="post" ref={out}><input name="closed" type="hidden" value="yes" /></form>
    </>
  );
}

"use client";

import { LOGIN_CODE_LENGTH } from "@liber/validators/src/account";
import { useState } from "react";
import { enterLoginCode, setUpLoginCode } from "../../server/account/settings";
import { ActionForm, SubmitButton } from "../ui/form";
import { CodeField } from "./code-form";
import styles from "./fields.module.css";
import { LogOutForm } from "./log-out-form";
import { refused } from "./refusal";

type Props = { next: string; support: string | null };

/** The six digits that the app on an admin's phone shows right now. */
export function LoginCodeForm({ next, support }: Props) {
  return (
    <>
      <Code next={next} starts />
      <div className={styles.foot}>
        <details className={styles.help}>
          <summary>Lost your phone?</summary>
          <div>
            <p>Another admin can reset your login code on your page under People. Then you set it up again.</p>
            {support ? <p>Nobody else is an admin? <a className="link" href={`mailto:${support}`}>Write to us</a></p> : null}
          </div>
        </details>
        <LogOut />
      </div>
    </>
  );
}

/** The first time: the secret goes into the app, and a code from there proves that it has arrived. */
export function SetUpLoginCode({ next }: Props) {
  const [made, setMade] = useState<{ picture: string; secret: string } | null>(null);
  if (!made) {
    return (
      <>
        <ActionForm action={setUpLoginCode} className={styles.form} onSuccess={({ data }) => setMade(data ?? null)} refused={refused}>
          <p>You need an authenticator app, like Google Authenticator or the Passwords app on an iPhone.</p>
          <SubmitButton className="button lg block">Start</SubmitButton>
        </ActionForm>
        <div className={styles.foot}><LogOut /></div>
      </>
    );
  }
  return (
    <div className={styles.form}>
      <p>Scan this picture with the app. Then enter the code that it shows.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- made for this one person, and never a file */}
      <img alt="QR code for your authenticator app" className={styles.scan} height={200} src={made.picture} width={200} />
      <details className={styles.help}>
        <summary>Can&apos;t scan it?</summary>
        <div><p>Type this key into the app:</p><p className={styles.key}>{made.secret.match(/.{1,4}/g)?.join(" ")}</p></div>
      </details>
      <Code next={next} />
    </div>
  );
}

const Code = ({ next, starts }: { next: string; starts?: boolean }) => (
  <ActionForm action={enterLoginCode} attempt className={styles.form} fields={{ next }} noValidate refused={refused}>
    <CodeField label={`${LOGIN_CODE_LENGTH}-digit code`} length={LOGIN_CODE_LENGTH} name="code" sendsItself starts={starts} />
    <SubmitButton className="button lg block">Continue</SubmitButton>
  </ActionForm>
);

const LogOut = () => <LogOutForm><button className="link" type="submit">Log out</button></LogOutForm>;

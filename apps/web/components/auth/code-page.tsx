import { CODE_WORKS_MS } from "../../server/account/codes";
import { mailPauseLeft } from "../../server/account/limits";
import type { Waiting } from "../../server/account/notes";
import { supportEmail } from "../../server/account/support";
import { AuthPage } from "./auth-page";
import { CodeForm } from "./code-form";
import { WaitForLink } from "./wait-for-link";

/** Where the code from the mail goes. It says the same whether the address has an account or not. */
export function CodePage({ note: { email, kind, next, sent } }: { note: Waiting }) {
  const expired = isExpired(sent);
  const address = <strong>{email}</strong>;
  const description = expired ? <>The code we sent to {address} is too old by now.</>
    : kind === "signup" ? <>We sent an email to {address}. Enter the code from it.</>
      : <>If {address} has a LiberDoor account, a code is on its way.</>;
  return (
    <AuthPage description={description} title={kind === "signup" ? "Confirm your email" : "Check your email"}>
      {/* After another mail it starts anew: the old code is gone and the field waits for the new one. */}
      <CodeForm key={sent} email={email} expired={expired} kind={kind} next={next} secondsLeft={mailPauseLeft(sent)} support={supportEmail()} />
      {kind === "signup" ? <WaitForLink /> : null}
    </AuthPage>
  );
}

const isExpired = (sent: number) => Date.now() - sent > CODE_WORKS_MS;

import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { AuthLink } from "../../../components/auth/auth-link";
import { AuthPage } from "../../../components/auth/auth-page";
import { AddressLinkForm, SignupLinkForm } from "../../../components/auth/link-form";
import { NewPasswordForm } from "../../../components/auth/new-password-form";
import { withNext } from "../../../lib/login-link";
import { newAddressOf } from "../../../server/account/addresses";
import { openedLink, signedUpHere } from "../../../server/account/links";
import { mayChoosePassword } from "../../../server/account/passwords";
import { sealLink } from "../../../server/account/tokens";
import { AppError } from "../../../server/core/errors";
import { clientIpFromHeaders } from "../../../server/rate-limit";
import { defaultPathForSessionUser, getSessionUser } from "../../../server/session";

export const metadata: Metadata = { robots: { index: false }, title: "Confirm" };

/** Where the links in our emails lead. Opening one changes nothing, because mail programs open links too: the button does. */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ left?: string; token_hash?: string; type?: string }> }) {
  const { left, token_hash: token = "", type } = await searchParams;
  if (left) {
    return (
      <AuthPage description="This address is confirmed. Now open the link in the email to your other one, or enter its code in your account." title="One more step">
        <Link className="button lg block" href="/account">Open your account</Link>
      </AuthPage>
    );
  }

  const link = await openedLink({ token, type }, { address: clientIpFromHeaders(await headers()) }).catch(tooMany);
  if (link instanceof AppError) return <NoLink description={link.message} title="Too many links" type={type} />;
  if (!link) {
    // This form has used it up, for a password that was refused. The next one needs no new link.
    const account = type === "recovery" ? await mayChoosePassword() : null;
    return account ? <NewPassword email={account.email} /> : <NoLink type={type} />;
  }
  const { email, kind, sentTo, userId } = link;
  const sealed = sealLink(link);
  if (kind === "recovery") return <NewPassword email={email} link={sealed} />;
  if (kind === "signup") {
    const here = Boolean(await signedUpHere(link));
    return (
      <AuthPage
        description={here ? <strong>{email}</strong> : <>Enter the password you chose for <strong>{email}</strong>.</>}
        title="Confirm your email"
      >
        <SignupLinkForm email={email} here={here} link={sealed} />
      </AuthPage>
    );
  }
  // The new mailbox does not learn the old address: it may belong to a stranger, after a typo.
  const isOld = sentTo === email;
  const change = isOld ? await newAddressOf(userId) : null;
  return (
    <AuthPage
      description={isOld ? <>Your account moves from <strong>{email}</strong> to <strong>{change?.email}</strong>.</> : <>Your LiberDoor account will use <strong>{sentTo}</strong>.</>}
      title={isOld ? "Change your email?" : "Confirm your new email"}
    >
      <AddressLinkForm link={sealed} />
    </AuthPage>
  );
}

/** One part, with the link and without it: what was typed and what was wrong with it stay. */
function NewPassword({ email, link }: { email: string; link?: string }) {
  return (
    <AuthPage description={<>For <strong>{email}</strong>. Other devices will be logged out.</>} title="Choose a new password">
      <NewPasswordForm email={email} link={link} />
    </AuthPage>
  );
}

function tooMany(error: unknown) {
  if (error instanceof AppError && error.code === "RATE_LIMITED") return error;
  throw error;
}

/** The way on without the link. Only a forgotten password needs a new code. After a sign-up logging in sends one, if it is still missing. */
async function NoLink({ description = "It was already used, or it's too old.", title = "This link no longer works", type }: { description?: string; title?: string; type?: string }) {
  const user = await getSessionUser().catch(() => null);
  const home = type === "email_change" ? "/account" : "";
  return (
    <AuthPage description={description} title={title}>
      {user ? <Link className="button lg block" href={home || defaultPathForSessionUser(user)}>Continue</Link> : (
        <div className="stack">
          <AuthLink className="button lg block" href={withNext("/login", home)}>Log in</AuthLink>
          {type === "recovery" && <AuthLink className="button secondary lg block" href="/forgot-password">Get a new code</AuthLink>}
        </div>
      )}
    </AuthPage>
  );
}

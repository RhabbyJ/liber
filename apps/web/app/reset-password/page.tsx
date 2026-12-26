import type { Metadata } from "next";
import Link from "next/link";
import { AuthPage } from "../../components/auth/auth-page";
import { NewPasswordForm } from "../../components/auth/new-password-form";
import { waiting } from "../../server/account/notes";
import { mayChoosePassword } from "../../server/account/passwords";

export const metadata: Metadata = { title: "New password" };

/** The step after a code or link from the mail. Opened without one it only says how to get one. */
export default async function ResetPasswordPage() {
  const account = await mayChoosePassword();
  if (!account) {
    return (
      <AuthPage description="First get a code by email. It works for one hour." title="Choose a new password">
        <Link className="button lg block" href="/forgot-password">Get a code</Link>
      </AuthPage>
    );
  }
  const first = (await waiting())?.kind === "signup";
  return (
    <AuthPage
      description={first ? "Your email is confirmed. This is the last step." : "Other devices will be logged out."}
      title={first ? "Choose a password" : "Choose a new password"}
    >
      <NewPasswordForm email={account.email} />
    </AuthPage>
  );
}

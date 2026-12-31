import type { Metadata } from "next";
import { AuthPage } from "../../components/auth/auth-page";
import { ForgotForm } from "../../components/auth/forgot-form";
import { safeInternalPath } from "../../lib/redirect";
import { getSessionUser } from "../../server/session";

export const metadata: Metadata = {
  alternates: { canonical: "/forgot-password" },
  description: "Choose a new password for your LiberDoor account with a code we email you.",
  title: "Forgot password",
};

/** Open to signed-in people too: they may not remember the one they would need to change it. */
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, user] = await Promise.all([searchParams, getSessionUser().catch(() => null)]);
  return (
    <AuthPage description="We'll email you a code to choose a new one." title="Forgot your password?">
      <ForgotForm email={user?.email} next={safeInternalPath(next, "")} />
    </AuthPage>
  );
}

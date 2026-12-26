import { redirect } from "next/navigation";
import { AuthPage } from "../../components/auth/auth-page";
import { LoginForm } from "../../components/auth/login-form";
import { LoginReason, LoginTitle } from "../../components/auth/login-words";
import { WaitingCode } from "../../components/auth/waiting-code";
import { safeInternalPath } from "../../lib/redirect";
import { pastSignIn } from "../../server/auth-intent";
import { getSessionUser } from "../../server/session";

export type LoginRoute = { searchParams: Promise<{ next?: string }> };

/** The same on a page of its own and over the page somebody is on (`over`). */
export async function Login({ over = false, searchParams }: LoginRoute & { over?: boolean }) {
  const next = safeInternalPath((await searchParams).next, "");
  // In an outage nobody can tell; the form then says so when it is sent.
  const user = await getSessionUser().catch(() => null);
  if (user) redirect(pastSignIn(user, { next, over }));

  return (
    <AuthPage description={<LoginReason />} over={over} title={<LoginTitle />}>
      <LoginForm next={next} />
      <WaitingCode />
    </AuthPage>
  );
}

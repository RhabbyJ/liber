import { SIGNUP_ROLES } from "@liber/validators/src/account";
import { redirect } from "next/navigation";
import { AuthPage } from "../../components/auth/auth-page";
import { SignupForm } from "../../components/auth/signup-form";
import { WaitingCode } from "../../components/auth/waiting-code";
import { safeInternalPath } from "../../lib/redirect";
import { pastSignIn, sideNotTheirs } from "../../server/auth-intent";
import { getSessionUser } from "../../server/session";

export type SignUpRoute = { searchParams: Promise<{ next?: string; role?: string }> };

/** The same on a page of its own and over the page somebody is on (`over`). */
export async function SignUp({ over = false, searchParams }: SignUpRoute & { over?: boolean }) {
  const asked = await searchParams;
  const next = safeInternalPath(asked.next, "");
  const role = SIGNUP_ROLES.find((known) => known === asked.role);
  // In an outage nobody can tell; the form then says so when it is sent.
  const user = await getSessionUser().catch(() => null);
  if (user) redirect(pastSignIn(user, { next: sideNotTheirs(user, role) ?? next, over }));

  return (
    <AuthPage over={over} title="Create account">
      <SignupForm next={next} role={role} />
      <WaitingCode />
    </AuthPage>
  );
}

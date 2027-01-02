import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthPage } from "../../../components/auth/auth-page";
import { LoginCodeForm, SetUpLoginCode } from "../../../components/auth/login-code";
import { safeInternalPath } from "../../../lib/redirect";
import { secondStepFor } from "../../../server/account/second-step";
import { supportEmail } from "../../../server/account/support";
import { requireUser } from "../../../server/session";

export const metadata: Metadata = { title: "Login code" };

/** For admins, after their password. Everybody else has nothing to do here. */
export default async function LoginCodePage({ searchParams }: PageProps<"/login/code">) {
  const next = safeInternalPath((await searchParams).next) || "/admin";
  const user = await requireUser(secondStepFor(next));
  if (!user.adminStep) redirect(next);
  const support = supportEmail();
  return user.adminStep === "ENTER" ? (
    <AuthPage description="Open the authenticator app on your phone and enter the code for LiberDoor." title="Enter your login code">
      <LoginCodeForm next={next} support={support} />
    </AuthPage>
  ) : (
    <AuthPage description="Admins can open people's private papers, so a password alone is not enough. From now on you also need a code from your phone." title="Set up your login code">
      <SetUpLoginCode next={next} support={support} />
    </AuthPage>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CodePage } from "../../../components/auth/code-page";
import { FORGOT_CODE_PAGE } from "../../../server/account/codes";
import { waiting } from "../../../server/account/notes";
import { defaultPathForSessionUser, getSessionUser } from "../../../server/session";

export const metadata: Metadata = { title: "Confirm your email" };

export default async function VerifyPage() {
  const note = await waiting();
  if (note?.kind === "recovery") redirect(FORGOT_CODE_PAGE);
  if (note) return <CodePage note={note} />;
  // Finished in another tab, or opened on another device. There they log in first, and then come back here.
  const user = await getSessionUser();
  redirect(user ? defaultPathForSessionUser(user) : "/login/again?why=code");
}

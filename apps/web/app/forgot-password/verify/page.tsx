import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CodePage } from "../../../components/auth/code-page";
import { waiting } from "../../../server/account/notes";

export const metadata: Metadata = { title: "Check your email" };

export default async function ForgotCodePage() {
  const note = await waiting();
  if (note?.kind !== "recovery") redirect("/forgot-password");
  return <CodePage note={note} />;
}
